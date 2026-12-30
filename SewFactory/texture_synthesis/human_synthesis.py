"""Human texture synthesis (paper Section 3.2.2).

A U-Net synthesizes the full human texture ``T_human``. The guidance
``R_head`` (head/pose/part condition maps) is injected into the network
through StyleGAN-style adaptive normalization: a guidance encoder produces
a style vector per block, and each AdaNorm layer re-scales/shifts the
normalized activations by learned affine parameters derived from it.
The final texture combines synthesis and the (warped) garment texture by
the paper's mask-fusion equation:

    T_gen = T_human * (1 - Mask) + T_garment * Mask
"""
import torch
import torch.nn as nn
import torch.nn.functional as F


class AdaNorm2d(nn.Module):
    """Adaptive instance normalization (StyleGAN modulation/demodulation
    style affine injection) conditioned on a global style vector."""

    def __init__(self, channels, style_dim):
        super().__init__()
        self.channels = channels
        self.affine = nn.Linear(style_dim, 2 * channels)
        nn.init.zeros_(self.affine.weight)
        nn.init.zeros_(self.affine.bias)

    def forward(self, x, style):
        n, c, h, w = x.shape
        mean = x.mean(dim=(2, 3), keepdim=True)
        std = x.std(dim=(2, 3), keepdim=True).clamp(min=1e-5)
        x = (x - mean) / std
        gamma, beta = self.affine(style).view(n, 2 * c, 1, 1).chunk(2, dim=1)
        return x * (1.0 + gamma) + beta


class _Block(nn.Module):
    def __init__(self, cin, cout, style_dim):
        super().__init__()
        self.conv1 = nn.Conv2d(cin, cout, 3, padding=1)
        self.norm1 = AdaNorm2d(cout, style_dim)
        self.conv2 = nn.Conv2d(cout, cout, 3, padding=1)
        self.norm2 = AdaNorm2d(cout, style_dim)

    def forward(self, x, style):
        x = F.leaky_relu(self.norm1(self.conv1(x), style), 0.2, True)
        x = F.leaky_relu(self.norm2(self.conv2(x), style), 0.2, True)
        return x


class GuidanceEncoder(nn.Module):
    """Encodes R_head guidance maps into a global style vector."""

    def __init__(self, in_ch, style_dim=256, base_ch=32):
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(in_ch, base_ch, 3, stride=2, padding=1), nn.LeakyReLU(0.2, True),
            nn.Conv2d(base_ch, base_ch * 2, 3, stride=2, padding=1), nn.LeakyReLU(0.2, True),
            nn.Conv2d(base_ch * 2, base_ch * 4, 3, stride=2, padding=1), nn.LeakyReLU(0.2, True),
            nn.AdaptiveAvgPool2d(1),
        )
        self.to_style = nn.Linear(base_ch * 4, style_dim)

    def forward(self, guidance):
        return self.to_style(self.net(guidance).flatten(1))


class HumanTextureSynthesis(nn.Module):
    """U-Net human-texture generator with R_head AdaNorm guidance."""

    def __init__(self, guidance_ch=8, style_dim=256, base_ch=64):
        super().__init__()
        self.base_ch = base_ch
        self.guidance_encoder = GuidanceEncoder(guidance_ch, style_dim)
        in_ch = guidance_ch + 3  # guidance maps + garment texture
        c1, c2, c3, c4 = base_ch, base_ch * 2, base_ch * 4, base_ch * 8
        self.enc1 = _Block(in_ch, c1, style_dim)
        self.enc2 = _Block(c1, c2, style_dim)
        self.enc3 = _Block(c2, c3, style_dim)
        self.enc4 = _Block(c3, c4, style_dim)
        self.dec3 = _Block(c4 + c3, c3, style_dim)
        self.dec2 = _Block(c3 + c2, c2, style_dim)
        self.dec1 = _Block(c2 + c1, c1, style_dim)
        self.to_rgb = nn.Conv2d(c1, 3, 3, padding=1)

    def synthesize_human(self, guidance, garment_texture):
        """T_human: full synthesized human texture in [-1, 1]."""
        style = self.guidance_encoder(guidance)
        x = torch.cat([guidance, garment_texture], dim=1)
        e1 = self.enc1(x, style)
        e2 = self.enc2(F.avg_pool2d(e1, 2), style)
        e3 = self.enc3(F.avg_pool2d(e2, 2), style)
        e4 = self.enc4(F.avg_pool2d(e3, 2), style)
        d3 = self.dec3(torch.cat([F.interpolate(e4, scale_factor=2, mode='nearest'), e3], 1), style)
        d2 = self.dec2(torch.cat([F.interpolate(d3, scale_factor=2, mode='nearest'), e2], 1), style)
        d1 = self.dec1(torch.cat([F.interpolate(d2, scale_factor=2, mode='nearest'), e1], 1), style)
        return torch.tanh(self.to_rgb(d1))

    def forward(self, guidance, garment_texture, mask):
        """Paper mask fusion: T_gen = T_human*(1-Mask) + T_garment*Mask."""
        t_human = self.synthesize_human(guidance, garment_texture)
        return t_human * (1.0 - mask) + garment_texture * mask, t_human

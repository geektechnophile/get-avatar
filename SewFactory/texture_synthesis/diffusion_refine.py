"""Diffusion refinement post-processing (paper Section 3.2.3).

SDEdit (Meng et al. 2021; Rombach et al. 2022): the synthesized texture
``T_gen`` is perturbed with Gaussian noise up to an intermediate timestep
``t0`` under a DDPM schedule, then progressively denoised back to
``T_out`` by a learned noise-prediction U-Net. Generation uses the
deterministic DDIM update over a strided timestep subsequence.
"""
import math

import torch
import torch.nn as nn
import torch.nn.functional as F


class _ResBlock(nn.Module):
    def __init__(self, cin, cout, time_dim):
        super().__init__()
        self.conv1 = nn.Conv2d(cin, cout, 3, padding=1)
        self.time_mlp = nn.Sequential(nn.SiLU(), nn.Linear(time_dim, cout))
        self.conv2 = nn.Conv2d(cout, cout, 3, padding=1)
        self.skip = nn.Conv2d(cin, cout, 1) if cin != cout else nn.Identity()

    def forward(self, x, t_emb):
        h = F.silu(self.conv1(x))
        h = h + self.time_mlp(t_emb)[:, :, None, None]
        h = F.silu(self.conv2(h))
        return h + self.skip(x)


def _sinusoidal(t, dim):
    half = dim // 2
    freqs = torch.exp(-math.log(10000) * torch.arange(half, device=t.device).float() / half)
    args = t.float()[:, None] * freqs[None, :]
    return torch.cat([args.sin(), args.cos()], dim=-1)


class NoisePredictorUNet(nn.Module):
    """Epsilon-prediction U-Net with sinusoidal timestep conditioning."""

    def __init__(self, base_ch=64, time_dim=256):
        super().__init__()
        self.time_dim = time_dim
        self.time_mlp = nn.Sequential(nn.Linear(time_dim, time_dim), nn.SiLU(),
                                      nn.Linear(time_dim, time_dim))
        c1, c2, c3 = base_ch, base_ch * 2, base_ch * 4
        self.in_conv = nn.Conv2d(3, c1, 3, padding=1)
        self.down1 = _ResBlock(c1, c1, time_dim)
        self.down2 = _ResBlock(c1, c2, time_dim)
        self.down3 = _ResBlock(c2, c3, time_dim)
        self.mid = _ResBlock(c3, c3, time_dim)
        self.up3 = _ResBlock(c3 + c2, c2, time_dim)
        self.up2 = _ResBlock(c2 + c1, c1, time_dim)
        self.up1 = _ResBlock(c1, c1, time_dim)
        self.out = nn.Conv2d(c1, 3, 3, padding=1)

    def forward(self, x, t):
        t_emb = self.time_mlp(_sinusoidal(t.long(), self.time_dim))
        h = self.in_conv(x)
        d1 = self.down1(h, t_emb)
        d2 = self.down2(F.avg_pool2d(d1, 2), t_emb)
        d3 = self.down3(F.avg_pool2d(d2, 2), t_emb)
        m = self.mid(F.avg_pool2d(d3, 2), t_emb)
        u3 = self.up3(torch.cat([F.interpolate(m, scale_factor=2, mode='nearest'), d3], 1), t_emb)
        u2 = self.up2(torch.cat([F.interpolate(u3, scale_factor=2, mode='nearest'), d2], 1), t_emb)
        u1 = self.up1(torch.cat([F.interpolate(u2, scale_factor=2, mode='nearest'), d1], 1), t_emb)
        return self.out(u1)


class _DiffusersNoisePredictor(nn.Module):
    """Adapter exposing a diffusers UNet2DModel through the (x, t) -> eps
    interface used by SDEditRefiner."""

    def __init__(self, unet):
        super().__init__()
        self.unet = unet

    def forward(self, x, t):
        out = self.unet(sample=x, timestep=t, return_dict=False)
        if isinstance(out, (tuple, list)):
            return out[0]
        return out.sample


class SDEditRefiner(nn.Module):
    """SDEdit: noise T_gen to t0, then DDIM-denoise to T_out.

    Weight provenance (explicit, no silent placeholder):
    * ``pretrained_model_id`` given -> loads REAL pretrained diffusion
      weights via diffusers (e.g. ``google/ddpm-celebahq-256``,
      subfolder ``unet``), frozen (requires_grad=False). Requires the
      ``diffusers`` package and network access on first use.
    * omitted -> instantiates ``NoisePredictorUNet`` with random init;
      it is UNTRAINED until fit with ``training_loss`` (the texture
      synthesis trainer does this when no pretrained id is passed).
    """

    def __init__(self, timesteps=1000, beta_start=1e-4, beta_end=0.02, base_ch=64,
                 pretrained_model_id=None, pretrained_subfolder='unet'):
        super().__init__()
        self.timesteps = timesteps
        betas = torch.linspace(beta_start, beta_end, timesteps)
        alphas_cumprod = torch.cumprod(1.0 - betas, dim=0)
        self.register_buffer('alphas_cumprod', alphas_cumprod)
        self.pretrained_model_id = pretrained_model_id
        self.sample_size = None
        if pretrained_model_id:
            try:
                from diffusers import UNet2DModel
            except ImportError as e:
                raise ImportError(
                    'SDEditRefiner(pretrained_model_id=...) requires the '
                    'diffusers package: pip install diffusers') from e
            unet = UNet2DModel.from_pretrained(pretrained_model_id,
                                               subfolder=pretrained_subfolder)
            if unet.config.in_channels != 3 or unet.config.out_channels != 3:
                raise ValueError(
                    f'pretrained UNet must be pixel-space 3-channel, got '
                    f'in={unet.config.in_channels} out={unet.config.out_channels}')
            for _prm in unet.parameters():
                _prm.requires_grad_(False)
            self.model = _DiffusersNoisePredictor(unet)
            self.sample_size = getattr(unet.config, 'sample_size', None)
        else:
            self.model = NoisePredictorUNet(base_ch=base_ch)

    def q_sample(self, x0, t, noise=None):
        noise = torch.randn_like(x0) if noise is None else noise
        acp = self.alphas_cumprod[t].view(-1, 1, 1, 1)
        return torch.sqrt(acp) * x0 + torch.sqrt(1.0 - acp) * noise, noise

    @torch.no_grad()
    def refine(self, t_gen, t0=200, steps=50):
        """Perturb ``t_gen`` to ``t0`` and DDIM-denoise in ``steps`` steps."""
        if not (0 <= t0 < self.timesteps):
            raise ValueError(f't0 must be in [0, {self.timesteps}), got {t0}')
        if self.sample_size is not None and t_gen.shape[-1] != self.sample_size:
            raise ValueError(
                f'pretrained UNet expects {self.sample_size}x{self.sample_size} '
                f'inputs, got {t_gen.shape[-1]}x{t_gen.shape[-2]}; resize first')
        device = t_gen.device
        x, _ = self.q_sample(t_gen, torch.full((t_gen.size(0),), t0, device=device, dtype=torch.long))
        ts = torch.linspace(t0, 0, steps + 1, device=device).long().tolist()
        for i in range(steps):
            t_cur, t_next = ts[i], ts[i + 1]
            t_batch = torch.full((x.size(0),), t_cur, device=device, dtype=torch.long)
            eps = self.model(x, t_batch)
            acp_cur = self.alphas_cumprod[t_cur]
            acp_next = self.alphas_cumprod[t_next] if t_next >= 0 else torch.tensor(1.0, device=device)
            x0_pred = (x - torch.sqrt(1.0 - acp_cur) * eps) / torch.sqrt(acp_cur)
            x0_pred = x0_pred.clamp(-1.0, 1.0)
            x = torch.sqrt(acp_next) * x0_pred + torch.sqrt(1.0 - acp_next) * eps
        return x

    def training_loss(self, x0, t=None):
        """Standard epsilon-prediction objective for the refiner network."""
        b = x0.size(0)
        t = torch.randint(0, self.timesteps, (b,), device=x0.device) if t is None else t
        x_t, noise = self.q_sample(x0, t)
        pred = self.model(x_t, t)
        return F.mse_loss(pred, noise)

    def forward(self, t_gen, t0=200, steps=50):
        return self.refine(t_gen, t0=t0, steps=steps)

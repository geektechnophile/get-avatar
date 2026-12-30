"""Neural texture extraction (paper Section 3.2.1).

A garment texture image is encoded by a CNN with a shared learnable
encoder ``T_enc``; a cross-attention mechanism produces the neural texture
``T_tex``; the DensePose model predicts UV coordinates for the target
human, and ``T_tex`` is bilinearly sampled at those coordinates to form
the warped garment texture on the human body.
"""
import torch
import torch.nn as nn
import torch.nn.functional as F


class TextureEncoder(nn.Module):
    """Shared CNN encoder T_enc: image -> dense texture feature map."""

    def __init__(self, in_ch=3, base_ch=64, out_ch=64):
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(in_ch, base_ch, 3, padding=1), nn.LeakyReLU(0.2, True),
            nn.Conv2d(base_ch, base_ch, 3, stride=2, padding=1), nn.LeakyReLU(0.2, True),
            nn.Conv2d(base_ch, base_ch * 2, 3, padding=1), nn.LeakyReLU(0.2, True),
            nn.Conv2d(base_ch * 2, base_ch * 2, 3, stride=2, padding=1), nn.LeakyReLU(0.2, True),
            nn.Conv2d(base_ch * 2, out_ch, 3, padding=1), nn.LeakyReLU(0.2, True),
        )

    def forward(self, x):
        return self.net(x)


class CrossAttentionTexture(nn.Module):
    """Cross-attention between DensePose UV queries and texture tokens."""

    def __init__(self, dim=64, heads=4):
        super().__init__()
        self.attn = nn.MultiheadAttention(dim, heads, batch_first=True)
        self.norm = nn.LayerNorm(dim)

    def forward(self, uv_query, texture_map):
        """uv_query: (B, N, C) per-pixel UV embeddings on the target body;
        texture_map: (B, C, H, W) encoded source texture."""
        b, c, h, w = texture_map.shape
        kv = texture_map.flatten(2).permute(0, 2, 1)  # (B, H*W, C)
        out, _ = self.attn(self.norm(uv_query), kv, kv, need_weights=False)
        return uv_query + out


class DensePoseUVEstimator(nn.Module):
    """Adapter to facebookresearch DensePose (detectron2).

    Returns per-pixel UV coordinates in [-1, 1] (grid_sample convention)
    plus a foreground mask. Raises an informative error when the DensePose
    stack is unavailable -- run ``tools/resolve_datasets.py fetch-github
    densepose detectron2`` and install per upstream instructions.
    """

    def __init__(self, weights_path=None):
        super().__init__()
        try:
            from densepose import add_densepose_config  # noqa: F401
            from detectron2.config import get_cfg
        except ImportError as e:
            raise ImportError(
                'DensePose/detectron2 not installed. Fetch via '
                '`python tools/resolve_datasets.py fetch-github densepose` '
                'and install the DensePose/detectron2 stacks.') from e
        cfg = get_cfg()
        add_densepose_config(cfg)
        cfg.MODEL.WEIGHTS = weights_path or ''
        cfg.MODEL.DEVICE = 'cuda' if torch.cuda.is_available() else 'cpu'
        from detectron2.engine import DefaultPredictor
        self.predictor = DefaultPredictor(cfg)
        self._cfg = cfg

    def forward(self, images):
        """images: (B, 3, H, W) in [0, 1]. Returns (uv (B,2,H,W) in [-1,1], mask (B,1,H,W))."""
        outs = []
        for img in images.detach().cpu():
            arr = (img.permute(1, 2, 0).numpy() * 255).astype('uint8')
            outputs = self.predictor(arr)
            dp = outputs['densepose']
            uv = dp.uv.clone().to(images.device)  # (2, H, W) in [0, 1]
            uv = uv * 2.0 - 1.0
            mask = (dp.labels > 0).float().unsqueeze(0).to(images.device)
            outs.append((uv, mask))
        uv_all = torch.stack([o[0] for o in outs])
        mask_all = torch.stack([o[1] for o in outs])
        return uv_all, mask_all


class NeuralTextureExtractor(nn.Module):
    """Section 3.2.1 module: source garment image -> warped texture."""

    def __init__(self, tex_ch=64, heads=4):
        super().__init__()
        self.t_enc = TextureEncoder(in_ch=3, out_ch=tex_ch)
        self.uv_embed = nn.Sequential(
            nn.Conv2d(2, tex_ch, 3, padding=1), nn.LeakyReLU(0.2, True),
            nn.Conv2d(tex_ch, tex_ch, 3, padding=1), nn.LeakyReLU(0.2, True))
        self.cross_attn = CrossAttentionTexture(tex_ch, heads)
        self.to_rgb = nn.Conv2d(tex_ch, 3, 3, padding=1)

    def encode_texture(self, source_image):
        """T_tex: encoded neural texture of the source garment image."""
        return self.t_enc(source_image)

    def warp(self, texture_map, uv):
        """Bilinear sampling of T_tex at DensePose UV coordinates.

        uv: (B, 2, H, W) in [-1, 1] (u, v). Returns (B, C, H, W).
        """
        grid = uv.permute(0, 2, 3, 1)  # (B, H, W, 2)
        return F.grid_sample(texture_map, grid, mode='bilinear',
                             padding_mode='zeros', align_corners=True)

    def forward(self, source_image, uv):
        """Warped garment texture (RGB) on the target human.

        source_image: (B, 3, Hs, Ws) flat garment texture image.
        uv: (B, 2, H, W) DensePose coordinates in [-1, 1].
        """
        b, _, h, w = uv.shape
        t_tex = self.encode_texture(source_image)
        queries = self.uv_embed(uv).flatten(2).permute(0, 2, 1)  # (B, H*W, C)
        attended = self.cross_attn(queries, t_tex)                # (B, H*W, C)
        attended_map = attended.permute(0, 2, 1).view(b, -1, h, w)
        # Cross-attention output is already indexed by target-body pixels
        # (queries are DensePose UV embeddings); `warp` above implements
        # the explicit bilinear-sampling variant for direct T_tex warping.
        return torch.tanh(self.to_rgb(attended_map))

"""Train the SewFactory human texture synthesis network (Section 3.2).

Dataset layout (one folder per sample below --data-root):
    source.png     flat garment texture image (Section 3.2.1 input)
    uv.npy         DensePose UV in [-1, 1], shape (2, H, W)
    guidance.npy   R_head guidance maps, shape (Cg, H, W)
    mask.png       garment mask (1 inside garment region)
    target.png     ground-truth textured human image in [-1, 1] scaling

Training alternates discriminator and generator updates with the combined
pixel + perceptual + feature-matching + adversarial objective, and
periodically applies the SDEdit refinement (Section 3.2.3) for validation
renders. Requires PyTorch (+ torchvision VGG weights for perceptual loss).

Example:
    python -m texture_synthesis.train --data-root ./synth_data \
        --epochs 50 --out ./ckpts/texture_synthesis.pt
"""
import argparse
import os

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from torch.utils.data import DataLoader, Dataset

from .diffusion_refine import SDEditRefiner
from .human_synthesis import HumanTextureSynthesis
from .losses import PatchDiscriminator, TextureSynthesisLoss
from .texture_extractor import NeuralTextureExtractor


class SynthesisDataset(Dataset):
    def __init__(self, root):
        self.samples = []
        for name in sorted(os.listdir(root)):
            d = os.path.join(root, name)
            if os.path.isdir(d):
                self.samples.append(d)

    def __len__(self):
        return len(self.samples)

    @staticmethod
    def _img(path):
        arr = np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 127.5 - 1.0
        return torch.from_numpy(arr).permute(2, 0, 1)

    def __getitem__(self, idx):
        d = self.samples[idx]
        return dict(
            source=self._img(os.path.join(d, 'source.png')),
            uv=torch.from_numpy(np.load(os.path.join(d, 'uv.npy')).astype(np.float32)),
            guidance=torch.from_numpy(np.load(os.path.join(d, 'guidance.npy')).astype(np.float32)),
            mask=self._img(os.path.join(d, 'mask.png'))[:1],
            target=self._img(os.path.join(d, 'target.png')),
        )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--data-root', required=True)
    ap.add_argument('--epochs', type=int, default=50)
    ap.add_argument('--batch-size', type=int, default=4)
    ap.add_argument('--lr', type=float, default=2e-4)
    ap.add_argument('--out', default='texture_synthesis.pt')
    ap.add_argument('--pretrained-model-id', default='',
                    help='diffusers model id for REAL pretrained SDEdit weights '
                         '(e.g. google/ddpm-celebahq-256); empty = train UNet from scratch')
    ap.add_argument('--refine-every', type=int, default=5,
                    help='validate with SDEdit refinement every N epochs (0=off)')
    ap.add_argument('--device', default='cuda' if torch.cuda.is_available() else 'cpu')
    args = ap.parse_args()

    device = torch.device(args.device)
    loader = DataLoader(SynthesisDataset(args.data_root), batch_size=args.batch_size,
                        shuffle=True, drop_last=True)
    extractor = NeuralTextureExtractor().to(device)
    generator = HumanTextureSynthesis(guidance_ch=8).to(device)
    discriminator = PatchDiscriminator().to(device)
    refiner = SDEditRefiner(
        pretrained_model_id=(args.pretrained_model_id or None)).to(device)
    criterion = TextureSynthesisLoss()

    opt_g = torch.optim.Adam(list(extractor.parameters()) + list(generator.parameters()),
                             lr=args.lr, betas=(0.5, 0.999))
    opt_d = torch.optim.Adam(discriminator.parameters(), lr=args.lr, betas=(0.5, 0.999))
    _refiner_params = [prm for prm in refiner.model.parameters() if prm.requires_grad]
    opt_r = torch.optim.Adam(_refiner_params, lr=args.lr, betas=(0.5, 0.999)) \
        if _refiner_params else None
    if opt_r is None:
        print('SDEdit: frozen pretrained weights -- refiner training skipped')

    for epoch in range(args.epochs):
        for batch in loader:
            src = batch['source'].to(device); uv = batch['uv'].to(device)
            guidance = batch['guidance'].to(device); mask = batch['mask'].to(device)
            target = batch['target'].to(device)

            garment_tex = extractor(src, uv)
            t_gen, _ = generator(guidance, garment_tex, mask)

            # --- discriminator step ---
            real_logits, real_feats = discriminator(target, return_features=True)
            with torch.no_grad():
                fake_logits_d, _ = discriminator(t_gen.detach(), return_features=True)
            loss_d = criterion.discriminator_loss(real_logits, fake_logits_d)
            opt_d.zero_grad(); loss_d.backward(); opt_d.step()

            # --- generator + extractor step ---
            fake_logits, fake_feats = discriminator(t_gen, return_features=True)
            loss_g, parts = criterion.generator_loss(t_gen, target, fake_logits,
                                                     real_feats, fake_feats)
            opt_g.zero_grad(); loss_g.backward(); opt_g.step()

            # --- diffusion refiner step (epsilon prediction; skipped when
            # frozen pretrained weights are loaded) ---
            if opt_r is not None:
                loss_r = refiner.training_loss(target)
                opt_r.zero_grad(); loss_r.backward(); opt_r.step()
                _r_str = f'{loss_r.item():.4f}'
            else:
                _r_str = 'frozen'

            print(f'epoch {epoch} D={loss_d.item():.4f} G={loss_g.item():.4f} '
                  f'R={_r_str} ' +
                  ' '.join(f'{k}={v.item():.3f}' for k, v in parts.items()))

        if args.refine_every and (epoch + 1) % args.refine_every == 0:
            with torch.no_grad():
                t_out = refiner(t_gen.detach(), t0=200, steps=50)
                print(f'  [SDEdit validation] L1(T_gen)={F.l1_loss(t_gen, target).item():.4f} '
                      f'L1(T_out)={F.l1_loss(t_out, target).item():.4f}')

    torch.save({
        'extractor': extractor.state_dict(),
        'generator': generator.state_dict(),
        'discriminator': discriminator.state_dict(),
        'refiner': refiner.state_dict(),
    }, args.out)
    print(f'saved {args.out}')


if __name__ == '__main__':
    main()

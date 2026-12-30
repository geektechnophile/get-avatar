"""Training objectives for texture synthesis (paper Section 3.2.2).

Losses: pixel reconstruction (L1), perceptual loss (Johnson et al. 2016,
features of a VGG network), feature-matching loss (Xu et al. 2017,
intermediate discriminator features), and an adversarial loss.
"""
import torch
import torch.nn as nn
import torch.nn.functional as F


class PatchDiscriminator(nn.Module):
    """PatchGAN discriminator exposing intermediate features for the
    feature-matching loss."""

    def __init__(self, in_ch=3, base_ch=64):
        super().__init__()
        c1, c2, c3 = base_ch, base_ch * 2, base_ch * 4
        self.features = nn.ModuleList([
            nn.Conv2d(in_ch, c1, 4, stride=2, padding=1),
            nn.LeakyReLU(0.2, True),
            nn.Conv2d(c1, c2, 4, stride=2, padding=1),
            nn.InstanceNorm2d(c2), nn.LeakyReLU(0.2, True),
            nn.Conv2d(c2, c3, 4, stride=2, padding=1),
            nn.InstanceNorm2d(c3), nn.LeakyReLU(0.2, True),
            nn.Conv2d(c3, c3, 4, padding=1),
            nn.InstanceNorm2d(c3), nn.LeakyReLU(0.2, True),
        ])
        self.head = nn.Conv2d(c3, 1, 4, padding=1)

    def forward(self, x, return_features=False):
        feats = []
        h = x
        for layer in self.features:
            h = layer(h)
            if isinstance(layer, nn.LeakyReLU):
                feats.append(h)
        out = self.head(h)
        if return_features:
            return out, feats
        return out


class VGGPerceptual(nn.Module):
    """Perceptual features (Johnson et al. 2016) from pretrained VGG16."""

    def __init__(self):
        super().__init__()
        try:
            from torchvision.models import vgg16, VGG16_Weights
            weights = VGG16_Weights.IMAGENET1K_V1
            features = vgg16(weights=weights).features
        except Exception as e:  # pragma: no cover - environment dependent
            raise RuntimeError(
                'Perceptual loss requires torchvision VGG16 pretrained '
                'weights (download once with network access).') from e
        # conv1_2, conv2_2, conv3_3, conv4_3 slices
        self.slices = nn.ModuleList([
            features[:4], features[4:9], features[9:16], features[16:23]])
        for p in self.parameters():
            p.requires_grad_(False)
        self.register_buffer('mean', torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1))
        self.register_buffer('std', torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1))

    def forward(self, x):
        """x in [-1, 1] -> list of feature maps renormalized to ImageNet stats."""
        x = (x * 0.5 + 0.5 - self.mean) / self.std
        feats = []
        h = x
        for sl in self.slices:
            h = sl(h)
            feats.append(h)
        return feats


class TextureSynthesisLoss(nn.Module):
    """Combined Section 3.2.2 objective for the generator and discriminator."""

    def __init__(self, w_pixel=1.0, w_perceptual=1.0, w_feature_matching=10.0,
                 w_adversarial=1.0):
        super().__init__()
        self.weights = dict(pixel=w_pixel, perceptual=w_perceptual,
                            feature_matching=w_feature_matching,
                            adversarial=w_adversarial)
        self.perceptual = VGGPerceptual()

    def generator_loss(self, t_gen, t_target, fake_logits, real_feats, fake_feats):
        w = self.weights
        pixel = F.l1_loss(t_gen, t_target)
        gen_feats = self.perceptual(t_gen)
        tgt_feats = self.perceptual(t_target)
        perceptual = sum(F.l1_loss(g, t) for g, t in zip(gen_feats, tgt_feats))
        feature_matching = sum(F.l1_loss(f, r) for f, r in zip(fake_feats, real_feats)) / max(1, len(real_feats))
        adversarial = F.binary_cross_entropy_with_logits(
            fake_logits, torch.ones_like(fake_logits))
        total = (w['pixel'] * pixel + w['perceptual'] * perceptual
                 + w['feature_matching'] * feature_matching
                 + w['adversarial'] * adversarial)
        parts = dict(pixel=pixel, perceptual=perceptual,
                     feature_matching=feature_matching, adversarial=adversarial)
        return total, parts

    @staticmethod
    def discriminator_loss(real_logits, fake_logits):
        real = F.binary_cross_entropy_with_logits(real_logits, torch.ones_like(real_logits))
        fake = F.binary_cross_entropy_with_logits(fake_logits.detach(), torch.zeros_like(fake_logits))
        return real + fake

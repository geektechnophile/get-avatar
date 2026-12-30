"""SewFactory human texture synthesis network (paper Section 3.2).

Implements the three stages that the released repository originally
omitted (the released data was produced by this network):

* ``texture_extractor`` -- Section 3.2.1: neural texture extraction with a
  shared learnable encoder ``T_enc``, cross-attention, and DensePose
  bilinear warping of the learned texture ``T_tex``.
* ``human_synthesis``  -- Section 3.2.2: U-Net synthesis of the human
  texture with StyleGAN-style adaptive normalization conditioned on the
  ``R_head`` guidance, combined with the garment texture by the mask
  fusion equation ``T_gen = T_human * (1 - Mask) + T_garment * Mask``.
* ``losses``           -- Section 3.2.2 training objectives: pixel +
  perceptual (Johnson et al. 2016) + feature-matching (Xu et al. 2017) +
  adversarial losses.
* ``diffusion_refine`` -- Section 3.2.3: SDEdit diffusion post-processing
  (perturb ``T_gen`` with Gaussian noise, progressively denoise).

Requires PyTorch. DensePose UV estimation is provided through
``DensePoseUVEstimator`` when the facebookresearch DensePose/detectron2
stack is installed (see tools/resolve_datasets.py: ``densepose``).
"""
from .texture_extractor import NeuralTextureExtractor, DensePoseUVEstimator
from .human_synthesis import HumanTextureSynthesis, AdaNorm2d
from .losses import TextureSynthesisLoss, PatchDiscriminator
from .diffusion_refine import SDEditRefiner

__all__ = [
    'NeuralTextureExtractor', 'DensePoseUVEstimator',
    'HumanTextureSynthesis', 'AdaNorm2d',
    'TextureSynthesisLoss', 'PatchDiscriminator',
    'SDEditRefiner',
]

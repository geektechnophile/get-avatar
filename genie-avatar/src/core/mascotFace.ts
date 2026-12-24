/**
 * The Steam Genie face, traced from the 3D master sheet (35-block spec).
 *
 * The body and face geometry come from the master image itself (see
 * tools/assets/face_mesh.py: tall eye openings ≈46×50 sheet px, wide smile).
 * What is painted inside them is water steam fog with condensed
 * crystal elements (src/gl/face.ts, colours in core/igloo.ts): each eye
 * is a vapor-born crystal cluster around a glowing warm-white core that
 * drifts with the gaze (spec block 17, luminous gaze pulse), the nose is
 * a faceted crystal ridge condensing in the steam, and the smile is
 * rimmed with steam over pointed shard teeth. Sizes here are in the shader's
 * "sheet pixels" (the master scaled to 1045×1568): the cluster nearly
 * fills its opening like the master's own eyes, and the glowing core is
 * ~half its diameter.
 */
export const MASCOT_EYE = {
  /** Crystal cluster radius in sheet pixels. */
  irisR: 15.5,
  /** Glowing core radius at pupil strength 1 (canon coreRatio 0.48 of the cluster). */
  pupilR: 7.4,
  /** How far the glowing core travels with the gaze, in sheet pixels. */
  lookX: 10,
  lookY: 6,
} as const;
/** The resting expression: the master's friendly open smile, steam-rimed. Speech reshapes it. */
export const MASCOT_SMILE = { mouthSmile: .48, jawOpen: .14 } as const;

/**
 * The Ice-Elemental Genie face, traced from the 3D master sheet (35-block spec). Burly bare-torsoed
 * being with pointy ice ears (Scene.tsx adds ear shards to the Head bone), clean jaw — no beard,
 * no gold cuffs anywhere; below the waist the legs dissolve into the misty tail (blocks 01-15).
 *
 * The body and face geometry come from the master image itself (see
 * tools/assets/face_mesh.py: tall eye openings ≈46×50 sheet px, wide smile).
 * What is painted inside them is glacier ice (src/gl/face.ts, colours in
 * core/igloo.ts): each eye is a crystal shard cluster around a glowing
 * frost core that drifts with the gaze (spec block 17, luminous gaze
 * pulse), the nose is a faceted crystal ridge, and the smile is rimmed
 * with frost over pointed shard teeth. Sizes here are in the shader's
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
/** The resting expression: the master's friendly open smile, frost-rimed. Speech reshapes it. */
export const MASCOT_SMILE = { mouthSmile: .48, jawOpen: .14 } as const;

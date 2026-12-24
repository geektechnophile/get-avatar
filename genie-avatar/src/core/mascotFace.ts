/**
 * The mascot face, traced from the master image.
 *
 * assets/source/genie_face_master.png is the FitMe mascot with its face: tall
 * oval cyan eyes that fill the eye openings, big dark pupils set slightly
 * inboard and up, arched brows, and a wide open smile showing the upper teeth.
 * The eye and mouth outlines themselves are geometry, traced in
 * tools/assets/face_mesh.py (EYES, MU/ML, BROW); the numbers here are the
 * painted parts the face shader (src/gl/face.ts) draws inside those outlines,
 * in the same "sheet pixels" the shader already works in (the master scaled
 * to 1045x1568). The master's eye openings measure about 46x50 sheet pixels,
 * so a 19px iris radius (38px across, stretched tall by the shader's oval
 * scale) is what fills them the way the painting does.
 */
export const MASCOT_EYE = {
  /** Iris radius in sheet pixels. */
  irisR: 19,
  /** Pupil radius at pupil strength 1, in sheet pixels. */
  pupilR: 9.6,
  /** How far the iris/pupil travel with the gaze, in sheet pixels. */
  lookX: 13,
  lookY: 10,
} as const;
/** The resting expression: the master's wide smile, slightly open. */
export const MASCOT_SMILE = { mouthSmile: .62, jawOpen: .2 } as const;

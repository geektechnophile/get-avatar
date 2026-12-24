/**
 * The mascot face, rebuilt to human beauty standards (docs/IGLOO_REVERSE_ENGINEERING.md).
 *
 * This supersedes the traced cartoon mascot (tall cyan ovals filling the eye
 * openings, pupils half the iris, a wide toothy grin). The face is now a real
 * human woman's, at pageant symmetry: almond eyes one fifth of the face width,
 * an interspace of one eye-width, a straight nose of that same width, and a
 * serene closed-lip smile with a defined cupid's bow. Skin, iris, lips and
 * teeth colours live in core/igloo.ts (porcelain matched to the Igloo palette);
 * the painted parts the face shader draws inside the traced outlines are here,
 * in the same "sheet pixels" the shader works in (the master scaled to
 * 1045x1568). A human iris is ~11.8 mm on a ~140 mm face — about 18 sheet
 * pixels across, inside the 46px-wide eye openings, with real sclera showing
 * either side. The next texture rebake traces the new master
 * (assets/source/igloo_mascot_face_master.png) and the almond lid outlines in
 * tools/assets/face_mesh.py; until then the shader masks the tall eyeball caps
 * to an almond visible area (see src/gl/face.ts).
 */
export const MASCOT_EYE = {
  /** Iris radius in sheet pixels: 19.2px diameter ≈ 11.8mm at face scale. */
  irisR: 9.6,
  /** Pupil radius at pupil strength 1: ratio 0.37 to the iris (canon 4.2/11.8 ≈ 0.36). */
  pupilR: 3.6,
  /** How far the iris/pupil travel with the gaze, in sheet pixels (sclera now shows). */
  lookX: 7,
  lookY: 4,
} as const;
/** The resting expression: a serene, confident, lips-nearly-closed smile. Speech opens the mouth over it. */
export const MASCOT_SMILE = { mouthSmile: .38, jawOpen: .07 } as const;

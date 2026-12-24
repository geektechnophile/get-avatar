/**
 * Igloo tonality + human beauty canon — the single token source for the
 * mascot rebuild. Reverse-engineered from https://www.igloo.inc/ (see
 * docs/IGLOO_REVERSE_ENGINEERING.md); the face numbers are the neoclassical /
 * pageant canon the shader and the next texture rebake trace against.
 *
 * Igloo in one sentence: a matte-black void, frost-white ice light, slate
 * shadows, and colour only as a faint aurora iridescence at the edges.
 * Everything saturated (the old electric cyan/violet smoke, neon pink blush)
 * is desaturated toward those stops here — shaders, particles and CSS all
 * read from this file instead of hard-coding their own hues.
 */
export const IGLOO = {
  /** Matte-black void the whole experience sits in (Igloo screen 1). */
  void: '#050708',
  /** Panel black, one step above the void. */
  deep: '#0a1114',
  /** Raised slate surface. */
  raise: '#141e24',
  /** Hairline rules / leader lines. */
  hairline: '#57676f',
  /** Frost white: key light, primary type. */
  frost: '#eef4f3',
  /** Pale glacier: secondary light, soft type. */
  glacier: '#b7cdd2',
  /** Muted ice blue — the old #7fe3ff electric cyan, cooled to Igloo's register. */
  ice: '#aaceda',
  /** Aurora teal, used only as an edge hint. */
  aurora: '#86cbb8',
  /** Desaturated aurora violet, replacing the old saturated lilac. */
  violet: '#9aa8cc',
  /** Muted skin-rose accent, replacing neon pink. */
  rose: '#caa09a',
} as const;

/**
 * Porcelain skin matched to the Igloo palette: warm-neutral porcelain in the
 * light, cool slate in the folds — so the face reads as lit ice, not blue
 * smoke. Gradient stops for the face shader's remap of the painted texture.
 */
export const IGLOO_SKIN = {
  /** Lit porcelain (forehead, bridge, cheekbone tops, chin) — cool-neutral, as in the master. */
  porcelain: '#e9ebe4',
  /** Mid skin where the painting keeps its own detail, a breath of warmth. */
  mid: '#ddd5c9',
  /** Cool slate shadow (folds, jaw underside, socket). */
  shadow: '#aebfc7',
  /** Natural cheek blush — muted rose, never neon. */
  blush: '#c98f8f',
  /** Lip body: muted rose, lower lip lighter than the upper. */
  lip: '#b5767e',
  lipDeep: '#8f4f5c',
  lipLight: '#cb9098',
  /** Pearl teeth, warm white against the cool scene. */
  teeth: '#f7f1e6',
  teethRoot: '#c9b8a6',
} as const;

/** Glacial iris: slate-blue centre, steel mid-ring, near-black limbal ring. */
export const IGLOO_EYE = {
  centre: '#2e4a63',
  mid: '#5f87a3',
  collarette: '#9fc0cc',
  limbal: '#101c2c',
  sclera: '#f7f3ea',
  scleraCorner: '#cfdde2',
  lash: '#241a16',
} as const;

/**
 * The beauty canon (neoclassical fifths, pageant symmetry):
 * the face is five eye-widths across; the interspace between the eyes is one
 * eye-width; nose width equals that interspace; the mouth is about half the
 * nose-to-chin… in the fifths system the mouth spans the two inner-fifth
 * lines. Iris ~11.8 mm and pupil ~4.2 mm on a ~140 mm face give the shader
 * proportions in core/mascotFace.ts — a human eye, not a full-bleed oval.
 */
export const BEAUTY_CANON = {
  /** Face width measured in eye widths. */
  faceInEyeWidths: 5,
  eyeWidthOfFace: 1 / 5,
  /** Gap between inner corners, in eye widths. */
  intercanthalEyeWidths: 1,
  /** Alar (nose-wing) width equals the intercanthal distance. */
  noseWidthEyeWidths: 1,
  irisDiameterMm: 11.8,
  pupilDiameterMm: 4.2,
  /** Almond eye: visible height / width ≈ 0.45 (the old cartoon oval was >1). */
  eyeHeightWidthRatio: 0.45,
  /** Lower lip carries ~1.3× the upper lip's fullness. */
  lowerLipFullness: 1.3,
} as const;

/** Pupil-to-iris diameter ratio from the canon — the shader's human proportion. */
export const PUPIL_IRIS_RATIO = BEAUTY_CANON.pupilDiameterMm / BEAUTY_CANON.irisDiameterMm;

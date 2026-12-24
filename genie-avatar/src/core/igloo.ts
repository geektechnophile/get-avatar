/**
 * Igloo tonality + ice-face canon — token source for the Steam Genie rebuild.
 * Reverse-engineered from https://www.igloo.inc/ (docs/IGLOO_REVERSE_ENGINEERING.md):
 * matte-black void, frost-white ice light, slate shadows, aurora colour only
 * at the edges. The Genie from the 3D master sheet (assets/source/
 * fit_me_mascot.png) is re-skinned in exactly that register, and its face is
 * made of ice elements only — crystal shard eyes with glowing cores, a
 * faceted crystal nose ridge, shard teeth in a frost-rimed smile — no human
 * skin, no cartoon painting. (The previous human-beauty face was scrapped at
 * the user's request; see the doc's change history.)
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
  /** Frost white: key light, primary type, ice glints. */
  frost: '#eef4f3',
  /** Pale glacier: secondary light, soft type, thin ice. */
  glacier: '#b7cdd2',
  /** Muted ice blue — the Genie's body register. */
  ice: '#aaceda',
  /** Aurora teal, used only as an edge hint in the smoke. */
  aurora: '#86cbb8',
  /** Desaturated aurora violet edge hint. */
  violet: '#9aa8cc',
} as const;

/**
 * The Steam Genie's "skin": water-steam fog graded in Igloo's register —
 * bright warm-white vapor at the lit core, pale mist mid-tones, cool
 * grey-blue shadow in the folds. Changed from glacier ice at the user's
 * request (whole body to water steam fog); the face's crystal elements
 * now condense inside the steam (see STEAM_EYE).
 */
export const STEAM_SKIN = {
  /** Lit steam core (brow, nose ridge, chin, lip rim). */
  core: '#f7f8f6',
  /** Pale mist body of the vapor. */
  mist: '#c3d2d6',
  /** Cool grey shadow in the folds and cavities. */
  shadow: '#7e939c',
  /** Darkest vapor depth (open mouth, eye backing). */
  abyss: '#33454e',
  /** Condensed shard tooth: pale droplet-ice, white at the tip. */
  shard: '#e6eeee',
  shardTip: '#ffffff',
} as const;

/** Steam eye colours: deep vapor backing, mist facets, glowing white core. */
export const STEAM_EYE = {
  backing: '#3a5a6a',
  facetLo: '#7fa3b2',
  facetHi: '#d9ecec',
  core: '#ffffff',
  rim: '#f2f7f6',
} as const;

/**
 * Steam-face canon: the master sheet's traced openings (46px wide eyes in
 * sheet pixels) filled with a shard cluster — faceted ring shards around a
 * glowing core that drifts with the gaze (master spec block 17, luminous
 * gaze pulse). Numbers are consumed by src/gl/face.ts via core/mascotFace.ts.
 */
export const STEAM_FACE = {
  /** Radial shards around each eye core. */
  eyeShards: 9,
  /** Facet bands from core to rim. */
  eyeBands: 3,
  /** Core-to-cluster diameter ratio (the glow reads inside the crystal). */
  coreRatio: 0.48,
  /** Shard teeth across the upper jaw. */
  upperTeeth: 6,
  /** Teeth are pointed shards: tip narrower than root by this factor. */
  toothTaper: 0.45,
  /** Nose ridge facet segments from brow to tip. */
  noseFacets: 5,
} as const;

/**
 * Igloo tonality + ice-face canon — token source for the Ice-elemental Genie rebuild.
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
 * The Ice-Elemental Genie's "skin": glacier ice fog graded in Igloo's
 * register — frost core over slate shadow with a desaturated glacier
 * body (the user asked for no warm tones: nothing rosy, no gold).
 * The Genie is burly and shirtless (bare crystal torso, pointy ice ears
 * on the Head bone), clean-jawed — no beard — bare-wristed — no gold
 * cuffs — with legs that dissolve into a misty tail. Crystal elements
 * are the being itself now, not just face details.
 */
export const ICE_SKIN = {
  /** Lit frost core (brow, nose ridge, chin, lip rim). */
  core: '#eef7f7',
  /** Translucent glacier body of the ice fog. */
  mist: '#a8c8d4',
  /** Slate glacier shadow in the folds and cavities. */
  shadow: '#4d6d84',
  /** Darkest cavity blue (open mouth, eye backing). */
  abyss: '#1d3a4e',
  /** Shard tooth: pale translucent ice, white at the tip. */
  shard: '#dceef2',
  shardTip: '#ffffff',
} as const;

/** Crystal eye colours: abyss backing, glacier facets, glowing frost core. */
export const ICE_EYE = {
  backing: '#274b63',
  facetLo: '#5f8aa5',
  facetHi: '#bfe0ea',
  core: '#eafcff',
  rim: '#f4fbfb',
} as const;

/**
 * Ice-face canon: the master sheet's traced openings (46px wide eyes in
 * sheet pixels) filled with a shard cluster — faceted ring shards around a
 * glowing core that drifts with the gaze (master spec block 17, luminous
 * gaze pulse). Numbers are consumed by src/gl/face.ts via core/mascotFace.ts.
 */
export const ICE_FACE = {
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

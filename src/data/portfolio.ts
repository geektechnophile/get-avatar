/**
 * Portfolio canon, taken from the reference site itself (igloo.inc at award):
 * exactly two companies, each frozen in its own unique ice block.
 *  PORTFOLIO_CO_01 — PUDGY PENGUINS  ->  /portfolio/pudgy-penguins
 *  PORTFOLIO_CO_02 — OVERPASS        ->  /portfolio/overpass
 * Facts below are the companies' public one-line truths (see docs/RECONSTRUCTION.md
 * §8 for sources and the explicit list of things we could NOT inspect and therefore
 * did not invent).
 */
export interface PortfolioItem {
  id: string;
  code: string;
  name: string;
  tagline: string;
  summary: string;
  temp: string;
  date: string;
  /** interior object kind built inside the block */
  inner: 'penguin' | 'links';
  container: 'box' | 'cylinder';
  website: string;
  socials: { label: string; href: string }[];
}

export const PORTFOLIO: PortfolioItem[] = [
  {
    id: 'pudgy-penguins',
    code: 'PORTFOLIO_CO_01',
    name: 'PUDGY PENGUINS',
    tagline: 'Consumer brands from community IP',
    summary:
      'Pudgy Penguins began in July 2021 as a collection of chubby penguin digital collectibles, and grew into a consumer brand: plushies, figurines and clip-ons sold at Walmart and Amazon from 2023, each connecting to Pudgy World. Igloo Inc is its parent company.',
    temp: 'TEMP -24.60',
    date: 'D 07.2021',
    inner: 'penguin',
    container: 'box',
    website: 'https://www.pudgypenguins.com',
    socials: [
      { label: 'X', href: 'https://x.com/pudgypenguins' },
      { label: 'Instagram', href: 'https://www.instagram.com/pudgypenguins' }
    ]
  },
  {
    id: 'overpass',
    code: 'PORTFOLIO_CO_02',
    name: 'OVERPASS',
    tagline: 'Licensing for collectible IP',
    summary:
      'OverpassIP is a platform that helps collectible holders license out the characters they own — turning community-held IP into real-world products, with holders sharing in the revenue their characters generate.',
    temp: 'TEMP -26.01',
    date: 'D 06.01.2023',
    inner: 'links',
    container: 'cylinder',
    website: 'https://x.com/OverpassIP',
    socials: [
      { label: 'X', href: 'https://x.com/OverpassIP' },
      { label: 'Website', href: 'https://x.com/OverpassIP' }
    ]
  }
];

/** The three particle-platform shapes — the reference's three social accounts. */
export const PLATFORMS = [
  { id: 'x', label: 'X', href: 'https://x.com/IglooInc', shape: 'glyph-x' },
  { id: 'instagram', label: 'Instagram', href: 'https://www.instagram.com/pudgypenguins', shape: 'glyph-camera' },
  { id: 'discord', label: 'Discord', href: 'https://discord.gg/pudgypenguins', shape: 'glyph-bubble' },
  { id: 'pudgy', label: 'Pudgy', href: 'https://www.pudgypenguins.com', shape: 'glyph-penguin' }
] as const;

export const MANIFESTO =
  'Our mission is to build the next generation of consumer brands at the intersection of Community, AI, and crypto.';

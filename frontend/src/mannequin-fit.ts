import type { WardrobeItem } from './utils/local-db';

/** Proportions measured by the backend, as fractions of the cutout's width. */
export type Fit = { ratio: number; axis: number; body: number; bodice?: number; waist: number; waist_axis: number;
  /** AI made this picture from the photo. */
  ironed?: boolean };
export type Placed = { id: string; left: number; top: number; width: number; height: number; z: number };

/** Landmarks of assets/images/mannequin.png on its drawing grid (scripts/make_mannequin.py). */
export const BODY = { width: 1200, height: 2200, center: 600, collar: 332, waist: 770, floor: 2135 };

const LAYER: Record<string, number> = { bottoms: 2, tops: 3, dresses: 3, outerwear: 4, shoes: 1, accessories: 5 };

// Accessories go where their tags say; anything else is held beside the hip.
const SPOTS: [RegExp, { x: number; y: number; width: number }][] = [
  [/\b(hat|cap|beanie|turban)\b/, { x: 600, y: 5, width: 240 }],
  [/\b(glasses|sunglasses)\b/, { x: 600, y: 135, width: 175 }],
  [/\b(necklace|scarf|dupatta|stole|tie|chain)\b/, { x: 600, y: 322, width: 210 }],
  [/\bbelt\b/, { x: 600, y: 760, width: 270 }],
  [/\b(watch|bracelet|bangle|ring)\b/, { x: 900, y: 940, width: 130 }],
];

/**
 * Where one cutout sits on the mannequin. A garment laid flat is wider than the body
 * it wraps, so it is made slightly narrower than tall instead of being drawn too short.
 */
export function placeGarment(item: Pick<WardrobeItem, 'id' | 'category' | 'tags'>, fit: Fit, index = 0): Placed {
  const z = LAYER[item.category] ?? 5;
  const at = (center: number, axis: number, top: number, width: number, height: number): Placed =>
    ({ id: item.id, left: center - axis * width, top, width, height, z });

  if (item.category === 'bottoms') {
    const width = 330 / Math.max(fit.waist, 0.25);
    const natural = width / fit.ratio;
    const long = natural / 330 > 2;
    return at(BODY.center, fit.waist_axis, BODY.waist, width, Math.min(natural * (long ? 1.4 : 1.2), 1220));
  }
  if (item.category === 'shoes') {
    const width = Math.min(310, 250 * fit.ratio);
    return at(BODY.center, 0.5, BODY.floor - width / fit.ratio, width, width / fit.ratio);
  }
  if (item.category === 'accessories') {
    const tags = item.tags.join(' ').toLowerCase();
    const spot = SPOTS.find(([words]) => words.test(tags))?.[1] || { x: 945, y: 900 + index * 300, width: 250 };
    const width = Math.min(spot.width, 330 * fit.ratio);
    return at(spot.x, 0.5, spot.y, width, width / fit.ratio);
  }
  const body = Math.max(fit.body, 0.25);
  const long = 1 / (body * fit.ratio) > 1.8; // kurtis, tunics and dresses
  // A flared skirt is far wider than the body, so dresses are sized by their bodice.
  const bodice = Math.max(fit.bodice ?? body, 0.25);
  const width = item.category === 'outerwear' ? 440 / body : item.category === 'dresses' || long ? Math.min(350 / bodice, 1000) : 405 / body;
  const top = item.category === 'outerwear' ? BODY.collar - 14 : BODY.collar;
  return at(BODY.center, fit.axis, top, width, Math.min((width / fit.ratio) * 1.12, 2060 - top));
}

/** The part of a garment left showing: a tucked hem ends at the waistband, sleeves stay inside a layer. */
export function visibleBox(p: Placed, worn: { tucked: boolean; layered: boolean }) {
  const half = 205;
  const left = worn.layered ? Math.max(p.left, BODY.center - half) : p.left;
  const right = worn.layered ? Math.min(p.left + p.width, BODY.center + half) : p.left + p.width;
  const bottom = worn.tucked ? Math.min(p.top + p.height, BODY.waist + 25) : p.top + p.height;
  return { left, top: p.top, width: right - left, height: bottom - p.top };
}

/** What to show for a piece: its AI shop photo when it has one. image_path is always the real photo. */
export const shownPhoto = (i: Pick<WardrobeItem, 'image_path' | 'cutout_path' | 'cutout_fit'>) =>
  (i.cutout_fit?.ironed && i.cutout_path) || i.image_path;

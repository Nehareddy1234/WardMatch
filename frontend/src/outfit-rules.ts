import type { WardrobeItem } from './utils/local-db';
import { lookScore } from './style-looks';

type Labelled = Pick<WardrobeItem, 'category' | 'tags'>;

const TOP_ONLY = 'top only';

/** A shirt that buttons up can be a normal top, or hang open over one. T-shirts and polos cannot. */
export function isButtonUp(item: Labelled): boolean {
  if (item.category !== 'tops' && item.category !== 'outerwear') return false;
  if (item.tags.includes(TOP_ONLY)) return false;
  const text = item.tags.join(' , ').toLowerCase().replace(/\b(t|tee|sweat|polo)[- ]?shirts?\b/g, '');
  return /\bshirts?\b|\bbutton[- ]?(ups?|downs?)\b|\bovershirt|\bshacket|\bflannel shirt/.test(text);
}

/** Tags after saying whether a piece can be worn open as a layer. */
export function setButtonUp(tags: string[], on: boolean): string[] {
  const rest = tags.filter(t => t !== TOP_ONLY && t !== 'button-up');
  return isButtonUp({ category: 'tops', tags: rest }) === on ? rest : [...rest, on ? 'button-up' : TOP_ONLY];
}

/** Whether a piece can fill this part of an outfit. */
export const canBe = (item: Labelled, slot: string) =>
  item.category === slot || ((slot === 'tops' || slot === 'outerwear') && isButtonUp(item));

const GARMENT = /\b(t-?shirt|tee|shirt|blouse|polo|kurti|kurta|tunic|tank|camisole|cami|crop top|sweater|sweatshirt|hoodie|jumper|top|jeans|trousers|pants|chinos|leggings|joggers|shorts|skirt|palazzos?|cargos?|dress|gown|saree|sari|lehenga|jumpsuit|anarkali|jacket|coat|blazer|cardigan|shacket|shrug|sneakers|heels|boots|sandals|flats|loafers|mules|shoes|bag|handbag|tote|cap|hat|belt|scarf|dupatta|stole|watch|necklace|earrings|sunglasses)$/i;
const PLAIN: Record<string, string> = { tops: 'top', dresses: 'dress', outerwear: 'layer', accessories: 'accessory' };

/** What to call a piece: "yellow kurti" where the tags say so, otherwise "yellow top". */
export function garmentName(item: Labelled & { color: string }): string {
  const noun = item.tags.find(t => t !== TOP_ONLY && GARMENT.test(t.trim()) && t.length <= 24)?.toLowerCase() || PLAIN[item.category] || item.category;
  const color = item.color.trim().toLowerCase();
  return color && !noun.includes(color) ? `${color} ${noun}` : noun;
}

export const wornAs = <T extends Labelled>(item: T, slot: string): T => (item.category === slot ? item : { ...item, category: slot });

/** The pieces with each button-up shirt marked as the top or as the layer, depending on what else is worn. Same order. */
export function asWorn<T extends Labelled>(items: T[]): T[] {
  let covered = items.some(i => i.category === 'dresses' || (i.category === 'tops' && !isButtonUp(i)));
  return items.map(i => {
    if (!isButtonUp(i)) return i;
    if (covered) return wornAs(i, 'outerwear');
    covered = true;
    return wornAs(i, 'tops');
  });
}

/** A top always needs bottoms. A dress is complete with or without them. */
export const lacksBottoms = (items: Labelled[]) =>
  asWorn(items).some(i => i.category === 'tops') && !items.some(i => i.category === 'bottoms');

export type Look = Record<string, WardrobeItem | undefined>;

export const toLook = (items: WardrobeItem[]): Look => {
  const worn = asWorn(items);
  return Object.fromEntries(items.map((item, n) => [worn[n].category, item]));
};

/** Moves a lone open shirt to the top, and gives every top the best matching bottoms in the closet. */
export function completeLook(look: Look, closet: WardrobeItem[]): Look {
  const next = { ...look };
  if (!next.tops && !next.dresses && next.outerwear && isButtonUp(next.outerwear)) { next.tops = next.outerwear; next.outerwear = undefined; }
  if (next.tops && !next.bottoms) {
    const pieces = Object.values(next).filter((i): i is WardrobeItem => !!i);
    const score = (b: WardrobeItem) => lookScore([...pieces, b]);
    next.bottoms = closet.filter(i => i.category === 'bottoms').sort((a, b) => score(b) - score(a))[0];
  }
  return next;
}

/** The look after pressing an arrow beside one of its parts. */
export function stepLook(look: Look, closet: WardrobeItem[], slot: string, by: number): Look {
  const elsewhere = Object.entries(look).filter(([s, i]) => s !== slot && i).map(([, i]) => i!.id);
  const pieces = closet.filter(i => canBe(i, slot) && !elsewhere.includes(i.id));
  // Bottoms can be changed under a top, but not taken off.
  const options: (WardrobeItem | undefined)[] = slot === 'bottoms' && look.tops && pieces.length ? pieces : [undefined, ...pieces];
  const at = options.findIndex(i => i?.id === look[slot]?.id);
  const next = options[(Math.max(at, 0) + by + options.length) % options.length];
  const after: Look = { ...look, [slot]: next };
  if (next && slot === 'tops') after.dresses = undefined;
  if (next && slot === 'dresses') {
    // Bottoms picked for a top do not carry over to a dress, unless it is a kurti or tunic.
    if (look.tops && !next.needs_bottom) after.bottoms = undefined;
    after.tops = undefined;
    if (next.needs_bottom && !after.bottoms) after.bottoms = completeLook({ tops: next }, closet).bottoms;
  }
  return completeLook(after, closet);
}

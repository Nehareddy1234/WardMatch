import type { WardrobeItem } from './utils/local-db';

/**
 * Styling knowledge, offline: outfit formulas and colour pairings that style boards
 * return to again and again. Nothing is fetched from Pinterest.
 */
type Piece = Pick<WardrobeItem, 'category' | 'color' | 'tags'>;
export type Mood = 'formal' | 'sport' | 'casual' | 'party' | undefined;

const has = (piece: Piece, pattern: RegExp) => pattern.test(piece.tags.join(' ').toLowerCase());

const FAMILIES: [RegExp, string][] = [
  [/navy/, 'navy'], [/(light|baby|sky|powder|pale) ?blue/, 'light blue'], [/denim/, 'denim'],
  [/off.?white|white|ivory|cream/, 'white'], [/beige|tan|camel|khaki|nude|taupe|sand/, 'beige'],
  [/brown|chocolate|rust/, 'brown'], [/gr[ea]y|charcoal|silver/, 'grey'], [/black/, 'black'],
  [/burgundy|maroon|wine/, 'burgundy'], [/pink|blush|rose|peach|coral/, 'pink'], [/red/, 'red'],
  [/mustard|gold/, 'mustard'], [/yellow/, 'yellow'], [/orange/, 'orange'],
  [/olive|sage|khaki/, 'olive'], [/teal|turquoise/, 'teal'], [/green|mint/, 'green'],
  [/lavender|lilac/, 'lavender'], [/purple|violet|magenta/, 'purple'], [/blue|indigo/, 'blue'],
];
const NEUTRAL = new Set(['white', 'beige', 'brown', 'grey', 'black', 'navy', 'denim']);

export function colorFamily(piece: Piece): string {
  if (has(piece, /\b(jeans|denim)\b/) && /blue|navy|denim|^$/.test(piece.color.toLowerCase())) return 'denim';
  return FAMILIES.find(([words]) => words.test(piece.color.toLowerCase()))?.[1] || '';
}

// 3: a pairing worth building a look on. Below zero: they fight.
const PAIRS: Record<string, number> = {};
const pair = (score: number, list: string) => list.split(',').forEach(p => { PAIRS[p.trim().split('+').sort().join('+')] = score; });
pair(3, 'white+beige, white+brown, white+navy, white+denim, white+black, white+light blue, white+olive, beige+brown, beige+black, beige+navy, beige+denim, beige+burgundy, beige+light blue, brown+light blue, brown+denim, brown+pink, black+denim, black+grey, navy+light blue, navy+grey, navy+burgundy, denim+red, denim+pink, denim+mustard, denim+olive, grey+pink, grey+burgundy, olive+brown, mustard+navy, mustard+white, lavender+white, lavender+grey, pink+burgundy, burgundy+purple, green+white, pink+white, burgundy+denim, teal+beige, pink+olive, teal+white');
pair(2.5, 'white+red, white+grey, white+yellow, white+blue, white+purple, white+burgundy, white+orange, black+red, black+pink, black+burgundy, black+olive, black+light blue, black+mustard, beige+olive, beige+pink, beige+grey, beige+green, beige+red, beige+blue, denim+yellow, denim+green, denim+orange, denim+grey, denim+navy, denim+light blue, denim+lavender, navy+pink, navy+red, navy+green, navy+yellow, brown+olive, brown+green, brown+mustard, brown+burgundy, light blue+pink, light blue+grey, light blue+burgundy, light blue+yellow, green+pink, red+pink, lavender+green, lavender+navy, lavender+denim, teal+mustard, teal+brown, blue+orange, burgundy+mustard, olive+mustard, olive+navy, teal+pink, grey+light blue');
pair(0, 'black+brown, black+navy, brown+grey, brown+navy, brown+purple, brown+blue');
pair(-2, 'red+green, red+orange, red+purple, red+olive, red+teal, orange+purple, orange+pink, orange+green, yellow+purple, yellow+red, green+purple, blue+green, blue+red, orange+burgundy, orange+red, yellow+pink, mustard+purple, mustard+red, teal+red, olive+purple');

export function pairing(a: Piece, b: Piece): number {
  const x = colorFamily(a), y = colorFamily(b);
  if (!x || !y) return 0.5;
  if (x === y) return x === 'denim' ? 1 : 2.5; // head-to-toe tonal
  const known = PAIRS[[x, y].sort().join('+')];
  if (known !== undefined) return known;
  return NEUTRAL.has(x) || NEUTRAL.has(y) ? 1.5 : -1;
}

type Formula = { name: string; mood?: Mood[]; pieces: [string, RegExp][]; why: string };
const any = /(?:)/;
const SHIRT = /(^|[^-\w])(shirt|button[- ]?(up|down)|overshirt|shacket)/;
/** Each piece of a formula must be matched by a different garment in the look. */
export const FORMULAS: Formula[] = [
  { name: 'Blazer and jeans', mood: ['casual', 'party'], pieces: [['outerwear', /blazer/], ['bottoms', /jeans|denim/], ['tops', any]], why: 'Sharp on top and relaxed below' },
  { name: 'Quiet tailoring', mood: ['formal'], pieces: [['bottoms', /trousers|pants|palazzo/], ['tops', /shirt(?!.*t-shirt)|blouse|sweater/]], why: 'Clean lines, nothing fussy' },
  { name: 'Model off duty', mood: ['casual'], pieces: [['tops', /t-shirt|tee|tank/], ['bottoms', /jeans|denim/]], why: 'The simplest formula there is, and it always works' },
  { name: 'Knit and skirt', mood: ['casual', 'party', 'formal'], pieces: [['tops', /sweater|knit|hoodie/], ['bottoms', /skirt/]], why: 'A soft, chunky top balances a floaty skirt' },
  { name: 'Tee and skirt', mood: ['casual'], pieces: [['tops', /t-shirt|tee|tank/], ['bottoms', /skirt/]], why: 'A plain tee keeps a skirt easy' },
  { name: 'Romantic blouse', mood: ['party', 'casual'], pieces: [['tops', /blouse|corset|peplum|halter/], ['bottoms', /jeans|skirt|trousers|palazzo/]], why: 'One pretty piece, everything else simple' },
  { name: 'Weekend shirt', mood: ['casual'], pieces: [['tops', /(^|[^-])shirt/], ['bottoms', /jeans|shorts|denim/]], why: 'An easy shirt with denim or shorts' },
  { name: 'Kurti and palazzo', pieces: [['tops', /kurt[ai]/], ['bottoms', /palazzo|trousers/]], why: 'A long line over a wide leg' },
  { name: 'Kurti and palazzo', pieces: [['dresses', /kurt[ai]/], ['bottoms', /palazzo|trousers/]], why: 'A long line over a wide leg' },
  { name: 'Kurti and jeans', mood: ['casual'], pieces: [['tops', /kurt[ai]/], ['bottoms', /jeans/]], why: 'Indo-western and easy to move in' },
  { name: 'Kurti and jeans', mood: ['casual'], pieces: [['dresses', /kurt[ai]/], ['bottoms', /jeans/]], why: 'Indo-western and easy to move in' },
  { name: 'Open shirt over a tee', mood: ['casual'], pieces: [['outerwear', SHIRT], ['tops', /t-?shirt|\btee\b|tank|cami|crop|sleeveless/]], why: 'An unbuttoned shirt works like a light jacket' },
  { name: 'Dress and open shirt', mood: ['casual'], pieces: [['dresses', any], ['outerwear', SHIRT]], why: 'An unbuttoned shirt makes a dress more relaxed' },
  { name: 'Festive drape', mood: ['party', 'formal'], pieces: [['dresses', /saree|lehenga|anarkali/], ['accessories', /jewel|earring|bangle|clutch|handbag/]], why: 'Let the drape lead and add one shine' },
  { name: 'Dress and jacket', mood: ['casual', 'party'], pieces: [['dresses', any], ['outerwear', /jacket|blazer|cardigan/]], why: 'A short layer gives a dress some shape' },
  { name: 'Dress and boots', mood: ['casual', 'party'], pieces: [['dresses', /dress|gown/], ['shoes', /boots/]], why: 'Soft with something tougher' },
  { name: 'Dress and sneakers', mood: ['casual'], pieces: [['dresses', /dress/], ['shoes', /sneakers/]], why: 'Dressed down just enough' },
  { name: 'Studio set', mood: ['sport'], pieces: [['tops', /t-shirt|tank|hoodie|sport/], ['bottoms', /shorts|leggings|joggers|sport/], ['shoes', /sneakers|sport/]], why: 'Everything moves with you' },
];

export const findFormula = (pieces: Piece[], mood?: Mood): Formula | undefined =>
  FORMULAS.filter(f => f.pieces.every(([category, pattern]) => pieces.some(p => p.category === category && has(p, pattern))))
    .sort((a, b) => fit(b, mood) - fit(a, mood))[0];
const fit = (f: Formula, mood: Mood) => (!mood ? 0 : f.mood?.includes(mood) ? 2 : f.mood ? -1 : 0) + f.pieces.length / 10;

const BUSY = /print|floral|flower|stripe|check|plaid|animal|zebra|leopard|embroider|polka|pattern|sequin/;
const shoeOrBag = (p: Piece) => p.category === 'shoes' || (p.category === 'accessories' && has(p, /bag|belt|clutch/));

/** How well pieces go together, from colour, formula and restraint. Around 0 is ordinary; below is a clash. */
export function lookScore(pieces: Piece[], mood?: Mood): number {
  const main = pieces.filter(p => p.category !== 'shoes' && p.category !== 'accessories');
  let score = 0;
  for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
    const both = main.includes(pieces[i]) && main.includes(pieces[j]);
    score += pairing(pieces[i], pieces[j]) * (both ? 1.5 : 0.5);
  }
  score /= Math.max(1, pieces.length - 1);
  const formula = findFormula(pieces, mood);
  if (formula) score += 2 + (mood && formula.mood ? (formula.mood.includes(mood) ? 1.5 : -1.5) : 0);
  const loud = new Set(pieces.map(colorFamily).filter(c => c && !NEUTRAL.has(c)));
  if (loud.size > 2) score -= 3 * (loud.size - 2);
  if (pieces.filter(p => has(p, BUSY)).length > 1) score -= 2.5;
  const leather = pieces.filter(shoeOrBag);
  if (leather.length > 1 && new Set(leather.map(colorFamily)).size === 1) score += 0.8; // bag echoes the shoes
  return score;
}

/** The main pair decides whether a look really works. */
export function clashes(pieces: Piece[]): boolean {
  const main = pieces.filter(p => p.category !== 'shoes' && p.category !== 'accessories');
  return main.some((a, i) => main.slice(i + 1).some(b => pairing(a, b) < 0));
}

/** One or two plain sentences on why the look works. */
export function explainLook(pieces: Piece[], mood?: Mood): string {
  if (clashes(pieces)) return 'This is the closest match in your closet, but the colours compete. A white, beige, black or denim piece would settle it.';
  const formula = findFormula(pieces, mood);
  const main = pieces.filter(p => p.category !== 'shoes' && p.category !== 'accessories');
  const [a, b] = main.map(colorFamily);
  const colours = !a || !b ? '' : a === b ? `Tonal ${a} from top to bottom looks deliberate.`
    : pairing(main[0], main[1]) >= 2.5 ? `${a.charAt(0).toUpperCase() + a.slice(1)} with ${b} is a pairing that always looks good.` : '';
  return [formula && `${formula.name}. ${formula.why}.`, colours].filter(Boolean).join(' ');
}

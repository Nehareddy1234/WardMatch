import type { WardrobeItem } from './utils/local-db';
import { lookScore, explainLook, clashes, Mood } from './style-looks';
import { asWorn, canBe, isButtonUp, lacksBottoms, wornAs } from './outfit-rules';

const PARTY = ['party', 'date', 'festive', 'festival', 'club', 'birthday', 'evening', 'night'];

const neutral = /^(black|white|cream|beige|grey|gray|navy|brown|neutral|ivory|tan)(\s|$)/i;
const groups: Record<string, string[]> = {
  formal: ['formal', 'office', 'work', 'business', 'wedding', 'dinner', 'tailored', 'smart'],
  sport: ['sport', 'gym', 'workout', 'athletic', 'running'],
  casual: ['casual', 'everyday', 'today', 'weekend', 'relaxed', 'denim'],
};
const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter(Boolean);

/** "Pink top, navy bottoms and brown shoes" */
export function listPieces(items: (Pick<WardrobeItem, 'color' | 'category'> & { tags?: string[] })[]) {
  const names = items.map(i => `${i.color} ${i.category === 'outerwear' && isButtonUp({ tags: [], ...i }) ? 'open shirt' : ({ tops: 'top', dresses: 'dress', accessories: 'accessory' } as Record<string, string>)[i.category] || i.category}`.trim());
  const text = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export type Weather = 'hot' | 'mild' | 'cold' | 'rainy';
export type MatchOptions = {
  weather?: Weather;
  /** Pieces the outfit must contain. */
  keep?: string[];
  /** The held piece worn as the layer: tells an open shirt from one worn as the top. */
  layer?: string;
  /** Combinations already shown; skipped until every other one has been. */
  seen?: string[][];
  /** Times each piece was worn. Neglected pieces win close calls. */
  wears?: Record<string, number>;
};

const WEATHER: Record<Weather, { good: string[]; bad: string[] }> = {
  hot: { good: ['linen', 'cotton', 'summer', 'shorts', 'sleeveless', 'sandals'], bad: ['wool', 'winter', 'sweater', 'hoodie', 'boots', 'fleece', 'coat'] },
  mild: { good: [], bad: [] },
  cold: { good: ['wool', 'winter', 'sweater', 'hoodie', 'boots', 'fleece', 'warm', 'coat'], bad: ['summer', 'shorts', 'sleeveless', 'sandals'] },
  rainy: { good: ['waterproof', 'raincoat', 'boots', 'jacket'], bad: ['suede', 'silk', 'sandals'] },
};

const same = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id));

/** Dresses that reach the floor or already have legs. */
const FULL = /gown|maxi|jumpsuit|saree|\bsari\b|lehenga/i;
/** Bottoms added to a dress that does not need them. */
const optional = (look: WardrobeItem[]) => (look.some(i => i.category === 'dresses' && !i.needs_bottom) ? look.find(i => i.category === 'bottoms') : undefined);
/** A dress is judged on its own, so bottoms make a variation of it and never outrank it just by matching. */
const needed = (look: WardrobeItem[]) => { const extra = optional(look); return look.filter(i => i !== extra); };
const extraBottoms = (look: WardrobeItem[]) => {
  const extra = optional(look), pair = extra && [look.find(i => i.category === 'dresses')!, extra];
  return pair ? 1.5 - lookScore(pair) * 0.2 + (clashes(pair) ? 4 : 0) : 0;
};

/** Transparent, offline rules. No image recognition or claims of AI inference. */
export function matchOutfit(items: WardrobeItem[], occasion: string, note = '', previous: string[][] = [], options: MatchOptions = {}) {
  const { weather, layer, keep = [], seen = [], wears = {} } = options;
  const kept = items.filter(i => keep.includes(i.id)).map(i => (i.id === layer ? wornAs(i, 'outerwear') : i));
  const requested = words(`${occasion} ${note}`);
  const group = Object.entries(groups).find(([, tags]) => tags.some(t => requested.includes(t)))?.[0];
  const score = (item: WardrobeItem) => {
    const tags = words(item.tags.join(' '));
    return requested.filter(t => tags.includes(t)).length * 4
      + (group ? groups[group].filter(t => tags.includes(t)).length * 3 : 0)
      - (group === 'formal' && tags.some(t => groups.sport.includes(t)) ? 8 : 0)
      + (weather ? tags.filter(t => WEATHER[weather].good.includes(t)).length * 2 - tags.filter(t => WEATHER[weather].bad.includes(t)).length * 5 : 0)
      - Math.min(wears[item.id] || 0, 5) * 0.2;
  };
  const category = (c: string) => {
    const held = kept.filter(i => i.category === c);
    return (held.length ? held : items.filter(i => canBe(i, c) && !keep.includes(i.id)).map(i => wornAs(i, c))).sort((a, b) => score(b) - score(a));
  };
  const bottoms = category('bottoms');
  const bases: WardrobeItem[][] = [];
  for (const top of category('tops')) for (const bottom of bottoms) bases.push([top, bottom]);
  for (const dress of category('dresses')) {
    // Kurtis and tunics always get bottoms. Other dresses may have them, except full-length ones.
    if (!dress.needs_bottom) bases.push([dress]);
    if (dress.needs_bottom || !FULL.test(dress.tags.join(' ')) || kept.some(i => i.category === 'bottoms')) for (const bottom of bottoms) bases.push([dress, bottom]);
  }
  // Every held top, dress or bottom has to be in the base; layers and shoes are added below.
  const core = kept.filter(i => ['tops', 'dresses', 'bottoms'].includes(i.category));
  const usable = bases.filter(base => core.every(i => base.some(b => b.id === i.id)));
  if (!usable.length) throw new Error(core.length && bases.length ? 'Nothing in your closet completes an outfit with the pieces you are holding.' : 'Add a top and bottom, or a complete dress. A kurti or tunic also needs a bottom.');
  const layered = weather === 'cold' || weather === 'rainy' || (!weather && /cold|winter|layer|coat|jacket/i.test(`${occasion} ${note}`));
  const mood: Mood = group as Mood || (requested.some(w => PARTY.includes(w)) ? 'party' : undefined);
  const forced = (c: string) => kept.some(i => i.category === c);
  // Style the strongest bases with several shoes, layers and extras, then judge whole looks.
  const strongest = usable.map(base => ({ base, value: needed(base).reduce((n, i) => n + score(i), 0) + lookScore(needed(base), mood) - extraBottoms(base) }))
    .sort((a, b) => b.value - a.value).slice(0, 80);
  const looks: WardrobeItem[][] = strongest.flatMap(({ base }) => {
    const best = (c: string, count: number) => category(c)
      .map(i => ({ i, value: score(i) + lookScore([...base, i], mood) })).sort((a, b) => b.value - a.value).slice(0, count).map(x => x.i);
    let layers: (WardrobeItem | null)[] = [];
    if (forced('outerwear')) layers = best('outerwear', 2);
    else {
      // An open shirt goes over something simple. Coats and jackets come first when it is cold.
      const suits = base[0].category === 'dresses' ? !FULL.test(base[0].tags.join(' ')) : /t-?shirt|\btee\b|tank|cami|crop|sleeveless/i.test(base[0].tags.join(' '));
      const options = best('outerwear', 99).filter(i => !base.some(b => b.id === i.id) && (!isButtonUp(i) || suits));
      const coats = options.filter(i => i.category === 'outerwear' && !isButtonUp(i));
      if (layered) layers = (coats.length ? coats : options).slice(0, 2);
      else if (weather !== 'hot' && (!mood || mood === 'casual')) layers = [...options.filter(isButtonUp).slice(0, 1), null];
    }
    const extras: (WardrobeItem | null)[] = best('accessories', 3);
    // An accessory that fights the outfit is left off. A layer in cold weather is not.
    if (!forced('accessories')) extras.push(null);
    let all: WardrobeItem[][] = [base];
    for (const options of [best('shoes', 3), layers, extras]) if (options.length) all = all.flatMap(look => options.map(o => (o ? [...look, o] : look)));
    return all;
  });
  const recent = previous.slice(0, 5);
  const ranked = looks.map(chosen => {
    const ids = chosen.map(i => i.id);
    const main = chosen.filter(i => ['tops', 'dresses', 'bottoms'].includes(i.category)).map(i => i.id);
    const repeat = recent.some(old => same(old, ids)) ? 8 : recent.some(old => main.every(id => old.includes(id))) ? 5 : 0;
    const shown = seen.filter(old => same(old, ids)).length;
    const base = seen.slice(-3).some(old => main.every(id => old.includes(id))) ? 2 : 0;
    // Averaged, so an outfit is not better just for having more pieces; extras add a little.
    const judged = needed(chosen);
    const tagged = judged.reduce((n, i) => n + score(i), 0) / judged.length * 2;
    return { chosen, score: tagged + lookScore(judged, mood) * 1.5 + judged.length * 0.6 - extraBottoms(chosen) - repeat - base - shown * 1000 };
  }).sort((a, b) => b.score - a.score);
  const chosen = ranked[0].chosen;
  const why = explainLook(chosen, mood);
  // The closet's own records, not the copies marked as top or layer.
  return { chosen: chosen.map(i => items.find(own => own.id === i.id)!), rationale: [`${listPieces(chosen)}.`, why, weather ? `Picked for ${weather} weather.` : 'Check the weather before you head out.'].filter(Boolean).join(' ') };
}

export function localAdvice(message: string, items: WardrobeItem[]): string {
  if (/color|colour/.test(message.toLowerCase())) return 'Local styling guide: use one main color and pair it with a neutral such as cream, navy, grey or black. Add occasion tags to your pieces to improve outfit suggestions. This guide cannot assess your complexion or photos.';
  try {
    return matchOutfit(items, message).rationale + ' You can make and save looks in Outfits. This is a rule-based suggestion from your labels, not AI.';
  } catch {
    return 'Local styling guide: add a top and bottom, or a complete dress, then label their colors and tags (for example casual, office or sport). I can suggest combinations from those labels. Photo interpretation and open-ended conversation require optional AI.';
  }
}

export type OutfitTip = { kind: 'swap' | 'add' | 'color' | 'occasion'; text: string; itemId?: string };

/** Rule-based ways to improve a look: swaps from the closet first, then gaps to fill. */
export function improveOutfit(outfit: WardrobeItem[], closet: WardrobeItem[], occasion = ''): OutfitTip[] {
  const tips: OutfitTip[] = [];
  const req = words(occasion);
  const group = Object.entries(groups).find(([, t]) => t.some(x => req.includes(x)))?.[0];
  const fits = (i: WardrobeItem) => !group || words(i.tags.join(' ')).some(t => groups[group].includes(t) || req.includes(t));
  const worn = asWorn(outfit);
  const has = (c: string) => worn.some(i => i.category === c);
  const owned = (c: string) => closet.filter(i => i.category === c && !outfit.some(o => o.id === i.id));
  const label = (i: WardrobeItem) => `${i.color} ${i.category}`.trim();

  if (lacksBottoms(outfit)) {
    const pick = owned('bottoms').sort((a, b) => lookScore([...outfit, b]) - lookScore([...outfit, a]))[0];
    tips.push(pick ? { kind: 'add', itemId: pick.id, text: `A top needs bottoms. Add your ${label(pick)}.` } : { kind: 'add', text: 'A top needs bottoms. You have none in your closet yet.' });
  }

  // Occasion mismatch → swap with a better-tagged piece the user owns.
  for (const piece of outfit) {
    if (!group || fits(piece)) continue;
    const alt = owned(piece.category).find(fits);
    tips.push(alt
      ? { kind: 'swap', itemId: alt.id, text: `Swap your ${label(piece)} for your ${label(alt)}, which is tagged for ${group}.` }
      : { kind: 'occasion', text: `Your ${label(piece)} ${/s$/.test(piece.category) ? 'are' : 'is'} not tagged for ${group}. A ${group} option in ${piece.category} would sharpen this look.` });
  }

  // Colour: no neutral anchor and several distinct colours.
  const colors = [...new Set(outfit.map(i => i.color.toLowerCase()).filter(Boolean))];
  if (colors.length > 2 && !colors.some(c => neutral.test(c))) {
    const anchor = outfit.find(i => i.category !== 'accessories');
    const alt = anchor && owned(anchor.category).find(i => neutral.test(i.color));
    tips.push(alt
      ? { kind: 'swap', itemId: alt.id, text: `${colors.length} colours compete. Try your ${label(alt)} as a neutral base.` }
      : { kind: 'color', text: `${colors.length} colours compete. A neutral piece (black, white, navy, beige) would tie it together.` });
  }

  // Missing finishing layers.
  const finishing: [string, string][] = [['shoes', 'Shoes complete the look'], ['accessories', 'A belt, bag or watch adds polish']];
  if (/cold|winter|layer|evening|night/i.test(occasion) || group === 'formal') finishing.push(['outerwear', 'A blazer or jacket adds structure']);
  for (const [cat, why] of finishing) {
    if (has(cat)) continue;
    const pick = owned(cat).sort((a, b) => lookScore([...outfit, b]) + (fits(b) ? 2 : 0) - lookScore([...outfit, a]) - (fits(a) ? 2 : 0))[0];
    tips.push(pick
      ? { kind: 'add', itemId: pick.id, text: `${why}. Add your ${label(pick)}.` }
      : { kind: 'add', text: `${why}. You have none in your closet yet.` });
  }
  return tips;
}

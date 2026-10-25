import type { WardrobeItem } from './utils/local-db';

const neutral = /^(black|white|cream|beige|grey|gray|navy|brown|neutral|ivory|tan)(\s|$)/i;
const groups: Record<string, string[]> = {
  formal: ['formal', 'office', 'work', 'business', 'wedding', 'dinner', 'tailored', 'smart'],
  sport: ['sport', 'gym', 'workout', 'athletic', 'running'],
  casual: ['casual', 'everyday', 'today', 'weekend', 'relaxed', 'denim'],
};
const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter(Boolean);

/** Transparent, offline rules. No image recognition or claims of AI inference. */
export function matchOutfit(items: WardrobeItem[], occasion: string, note = '', previous: string[][] = []) {
  const requested = words(`${occasion} ${note}`);
  const group = Object.entries(groups).find(([, tags]) => tags.some(t => requested.includes(t)))?.[0];
  const score = (item: WardrobeItem) => {
    const tags = words(item.tags.join(' '));
    return requested.filter(t => tags.includes(t)).length * 4
      + (group ? groups[group].filter(t => tags.includes(t)).length * 3 : 0)
      - (group === 'formal' && tags.some(t => groups.sport.includes(t)) ? 8 : 0);
  };
  const category = (c: string) => items.filter(i => i.category === c).sort((a, b) => score(b) - score(a));
  const bottoms = category('bottoms');
  const bases: WardrobeItem[][] = [];
  for (const top of category('tops')) for (const bottom of bottoms) bases.push([top, bottom]);
  for (const dress of category('dresses')) {
    if (dress.needs_bottom) for (const bottom of bottoms) bases.push([dress, bottom]);
    else bases.push([dress]);
  }
  if (!bases.length) throw new Error('Add a top and bottom, or a complete dress. A kurti or tunic also needs a bottom.');
  const harmony = (a: WardrobeItem, b: WardrobeItem) =>
    neutral.test(a.color) || neutral.test(b.color) || a.color.toLowerCase() === b.color.toLowerCase() ? 2 : 0;
  const ranked = bases.map(base => {
    const chosen = [...base];
    for (const c of ['shoes', 'outerwear', 'accessories']) {
      if (c === 'outerwear' && !/cold|winter|layer|coat|jacket/i.test(`${occasion} ${note}`)) continue;
      const options = category(c).sort((a, b) => (score(b) + harmony(base[0], b)) - (score(a) + harmony(base[0], a)));
      if (options[0]) chosen.push(options[0]);
    }
    const repeat = previous.slice(0, 5).some(ids => ids.length === chosen.length && chosen.every(i => ids.includes(i.id)));
    return { chosen, score: chosen.reduce((n, i) => n + score(i), 0) + (base[1] ? harmony(base[0], base[1]) : 0) - (repeat ? 3 : 0) };
  }).sort((a, b) => b.score - a.score);
  const chosen = ranked[0].chosen;
  return { chosen, rationale: `Local suggestion for ${occasion}: ${chosen.map(i => `${i.color} ${i.category}`).join(', ')}. Matched using your category, color and occasion tags; review the fit and weather before wearing.` };
}

export function localAdvice(message: string, items: WardrobeItem[]): string {
  if (/color|colour/.test(message.toLowerCase())) return 'Local styling guide: use one main color and pair it with a neutral such as cream, navy, grey or black. Add occasion tags to your pieces to improve outfit suggestions. This guide cannot assess your complexion or photos.';
  try {
    return matchOutfit(items, message).rationale + ' Open Outfits to create and save a look. This is a rule-based suggestion, not an AI conversation.';
  } catch {
    return 'Local styling guide: add a top and bottom, or a complete dress, then label their colors and tags (for example casual, office or sport). I can suggest combinations from those labels. Photo interpretation and open-ended conversation require optional AI.';
  }
}

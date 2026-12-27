import type { Outfit } from './utils/local-db';

/** Local calendar day, not UTC: an evening outfit must not land on tomorrow. */
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const nextDays = (count: number, from = new Date()) =>
  Array.from({ length: count }, (_, i) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));

/** Days each piece was worn. A planned day counts once it arrives. */
export function wearCounts(outfits: Pick<Outfit, 'item_ids' | 'dates'>[], today = dayKey()): Record<string, number> {
  const days: Record<string, Set<string>> = {};
  for (const o of outfits) for (const date of o.dates || []) {
    if (date <= today) for (const id of o.item_ids) (days[id] ||= new Set()).add(date);
  }
  return Object.fromEntries(Object.entries(days).map(([id, set]) => [id, set.size]));
}

export const costPerWear = (price?: number | null, wears = 0) =>
  price && wears ? Math.round((price / wears) * 100) / 100 : null;

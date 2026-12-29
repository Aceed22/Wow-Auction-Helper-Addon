// Shapes the market into the plain objects each screen shows.
import { priceCraft, rankCrafts, saleCut } from './crafts.js';
import { itemsInPatch, patchesFor } from './patches.js';
import { targetRecord, timing, trackRecord } from './timing.js';
import { patchWarnings, warningRecord } from './warnings.js';

const row = (market, item) => ({
  id: item.id, name: item.name, price: item.price, lowest: item.lowest, listed: item.listed,
  soldPerDay: item.soldPerDay, quality: item.quality, ...timing(market, item),
});

export function overview(market, faction) {
  const cut = saleCut(faction);
  return {
    ts: market.ts,
    cut,
    professions: market.professions,
    crafts: rankCrafts(market, cut),
    materials: [...market.usedIn.keys()].map((id) => market.items.get(id)).filter(Boolean).map((i) => row(market, i)),
    patches: market.patches.map((p) => ({ date: p.date, notes: p.notes, items: itemsInPatch(market, p) })),
    warnings: patchWarnings(market),
    warningRecord: warningRecord(market),
    record: trackRecord(market),
    targets: targetRecord(market),
    names: [...market.items.values()].map((i) => [i.id, i.name, i.soldPerDay ?? 0]),
  };
}

export function itemView(market, id, faction) {
  const item = market.items.get(id);
  if (!item) return null;
  const cut = saleCut(faction);
  return {
    ...row(market, item),
    series: item.series,
    now: { day: market.ts, price: item.price, listed: item.listed },
    patches: patchesFor(market, item),
    warnings: patchWarnings(market, { minSold: 0 }).flatMap((p) => p.items.filter((i) => i.id === id).map((i) => ({ ...i, date: p.date }))),
    recipes: (market.madeBy.get(id) ?? []).map((r) => priceCraft(market, r, cut)),
    usedIn: (market.usedIn.get(id) ?? [])
      .filter((r) => market.items.has(r.product))
      .map((r) => priceCraft(market, r, cut))
      .filter((c) => c.profit != null)
      .sort((a, b) => b.dailyProfit - a.dailyProfit)
      .slice(0, 8),
  };
}

export const watchView = (market, ids) => ids.map((id) => market.items.get(id)).filter(Boolean).map((i) => row(market, i));

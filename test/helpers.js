import { buildMarket } from '../src/core/market.js';
import { DAY } from '../src/core/stats.js';

export const TODAY = Date.parse('2026-12-28T00:00Z') / 1000;

/**
 * things: { name: { id, prices (oldest first, ending yesterday), now, sold, cls, sub, listed } }
 */
export function makeMarket(things, recipes = []) {
  const length = Math.max(...Object.values(things).map((t) => t.prices.length));
  const days = Array.from({ length: length + 1 }, (_, i) => TODAY - (length - i) * DAY);
  const rows = [];
  const items = {};
  for (const [name, t] of Object.entries(things)) {
    rows.push([t.id, '', name, 1, t.cls ?? 0, t.sub ?? 0, t.now, t.now, t.listed ?? 100, t.sold ?? 50]);
    items[t.id] = [...Array(length - t.prices.length).fill(null), ...t.prices.map((p) => p && [p, p, p, 10]), [t.now, t.now, t.now, 10]];
  }
  return buildMarket({
    items: { ts: TODAY + 3600, fields: ['id', 'bkey', 'name', 'q', 'cls', 'sub', 'minp', 'mkt', 'qty', 'sold_per_day'], rows },
    history: { days, fields: ['minp', 'mkt', 'med', 'qty'], items },
    recipes: { recipes, professions: { alchemy: 'Alchemy' } },
  });
}

export const flat = (price, n = 20) => Array(n).fill(price);

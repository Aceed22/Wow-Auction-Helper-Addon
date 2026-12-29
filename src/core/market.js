import { startOfDay } from './stats.js';

/**
 * Turns the price feed's compact arrays into one market object.
 * `series` for an item is [{ day, price, listed }] for completed days only:
 * today's figure is still moving, so it is kept apart as `item.price`.
 */
export function buildMarket({ items, history, recipes, patches = [] }) {
  const col = Object.fromEntries(items.fields.map((name, i) => [name, i]));
  const today = startOfDay(items.ts);
  const byId = new Map();

  for (const row of items.rows) {
    // Rows with a variant key are random-suffix gear ("of the Bear"), which
    // recipes never use and whose prices are not comparable with each other.
    if (row[col.bkey] !== '') continue;
    byId.set(row[col.id], {
      id: row[col.id],
      name: row[col.name],
      quality: row[col.q],
      cls: row[col.cls],
      sub: row[col.sub],
      lowest: row[col.minp],
      price: row[col.mkt],
      listed: row[col.qty],
      soldPerDay: row[col.sold_per_day],
      saleRate: row[col.sale_rate],
      series: [],
    });
  }

  const priceAt = history.fields.indexOf('mkt');
  const listedAt = history.fields.indexOf('qty');
  for (const [id, points] of Object.entries(history.items)) {
    const item = byId.get(Number(id));
    if (!item) continue;
    points.forEach((p, i) => {
      const day = history.days[i];
      if (p && day < today) item.series.push({ day, price: p[priceAt], listed: p[listedAt] });
    });
  }

  const recipeList = recipes.recipes.filter((r) => r.product != null && r.reagents.length);
  const madeBy = new Map();
  const usedIn = new Map();
  for (const r of recipeList) {
    push(madeBy, r.product, r);
    for (const [id] of r.reagents) push(usedIn, id, r);
  }

  return {
    ts: items.ts, today, items: byId, recipes: recipeList,
    professions: recipes.professions, madeBy, usedIn, patches,
    deposits: new Map(), // item -> deposit for one, read in the game by the addon
  };
}

function push(map, key, value) {
  if (map.has(key)) map.get(key).push(value);
  else map.set(key, [value]);
}

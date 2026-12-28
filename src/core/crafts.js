import { buyTarget, timing } from './timing.js';

/** The auction house keeps a share of each sale: 5% at faction houses, 15% at Blackwater. */
export const saleCut = (faction) => (faction === 'neutral' ? 0.15 : 0.05);

/**
 * Cost, sale value and profit for one craft of a recipe: now, at usual prices,
 * and if both the buy and sell targets are met.
 */
export function priceCraft(market, recipe, cut, timingOf = (item) => timing(market, item)) {
  const product = market.items.get(recipe.product);
  const materials = recipe.reagents.map(([id, count]) => {
    const item = market.items.get(id);
    if (!item) return { id, count, name: null, price: null, usual: null, buyAt: null, state: 'unknown', listed: 0 };
    const t = timingOf(item);
    return { id, count, name: item.name, price: item.price, usual: t.usual ?? item.price, buyAt: t.buyAt, state: t.state, listed: item.listed };
  });
  const missing = materials.filter((m) => m.price == null || m.listed < m.count).length;
  const known = missing === 0;
  const cost = known ? sum(materials.map((m) => m.price * m.count)) : null;
  const usualCost = known ? sum(materials.map((m) => m.usual * m.count)) : null;

  const sale = product ? timingOf(product) : null;
  const keep = recipe.qty * (1 - cut);
  const revenue = product ? product.price * keep : null;
  const usualRevenue = product ? (sale.usual ?? product.price) * keep : null;
  const buyAt = known && sale ? buyTarget(costHistory(market, recipe, sale.from)) : null;
  const sellAt = sale?.sellAt ?? null;

  const out = {
    spell: recipe.spell, productId: recipe.product, name: recipe.name, profession: recipe.profession, skill: recipe.skill,
    makes: recipe.qty, materials, missing, cost, usualCost, revenue, usualRevenue,
    price: product?.price ?? null, buyAt, sellAt,
    profit: minus(revenue, cost), usualProfit: minus(usualRevenue, usualCost),
    targetProfit: minus(sellAt == null ? null : sellAt * keep, buyAt),
    soldPerDay: product?.soldPerDay ?? null, settling: Boolean(sale?.settling),
  };
  out.advice = advise(out);
  return out;
}

const sum = (list) => list.reduce((a, b) => a + b, 0);
const minus = (a, b) => (a == null || b == null ? null : a - b);

/** What the full set of materials cost on each day since `from`, skipping days with one missing. */
function costHistory(market, recipe, from) {
  if (from == null) return [];
  const totals = new Map();
  for (const [id, count] of recipe.reagents) {
    for (const { day, price } of market.items.get(id).series) {
      if (day < from) continue;
      const t = totals.get(day) ?? { cost: 0, seen: 0 };
      t.cost += price * count;
      t.seen++;
      totals.set(day, t);
    }
  }
  return [...totals.values()].filter((t) => t.seen === recipe.reagents.length).map((t) => t.cost);
}

function advise({ profit, targetProfit, cost, buyAt, price, sellAt }) {
  if (profit == null || targetProfit == null) return 'unknown';
  if (targetProfit <= 0 && profit <= 0) return 'loss';
  const buy = cost <= buyAt;
  const sell = price >= sellAt;
  if (buy && sell && profit > 0) return 'both';
  if (sell) return 'sell';
  return buy ? 'buy' : 'wait';
}

/** Every craft whose product and materials all have a price. */
export function rankCrafts(market, cut) {
  const cache = new Map();
  const timingOf = (item) => {
    if (!cache.has(item.id)) cache.set(item.id, timing(market, item));
    return cache.get(item.id);
  };
  return market.recipes
    .filter((r) => market.items.has(r.product))
    .map((r) => priceCraft(market, r, cut, timingOf))
    .filter((c) => c.profit != null)
    .sort((a, b) => b.profit - a.profit);
}

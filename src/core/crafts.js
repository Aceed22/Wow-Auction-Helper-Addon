import { timing } from './timing.js';

/** The auction house keeps a share of each sale: 5% at faction houses, 15% at Blackwater. */
export const saleCut = (faction) => (faction === 'neutral' ? 0.15 : 0.05);

/** Cost, sale value and profit for one craft of a recipe, now and at usual prices. */
export function priceCraft(market, recipe, cut, timingOf = (item) => timing(market, item)) {
  const product = market.items.get(recipe.product);
  const materials = recipe.reagents.map(([id, count]) => {
    const item = market.items.get(id);
    if (!item) return { id, count, name: null, price: null, usual: null, state: 'unknown', listed: 0 };
    const t = timingOf(item);
    return { id, count, name: item.name, price: item.price, usual: t.usual ?? item.price, state: t.state, listed: item.listed };
  });
  const missing = materials.filter((m) => m.price == null || m.listed < m.count).length;
  const known = missing === 0;
  const cost = known ? sum(materials.map((m) => m.price * m.count)) : null;
  const usualCost = known ? sum(materials.map((m) => m.usual * m.count)) : null;

  const sale = product ? timingOf(product) : null;
  const keep = recipe.qty * (1 - cut);
  const revenue = product ? product.price * keep : null;
  const usualRevenue = product ? (sale.usual ?? product.price) * keep : null;
  const both = (a, b) => (a == null || b == null ? null : a - b);

  const out = {
    productId: recipe.product, name: recipe.name, profession: recipe.profession, skill: recipe.skill,
    makes: recipe.qty, materials, missing, cost, usualCost, revenue, usualRevenue,
    profit: both(revenue, cost), usualProfit: both(usualRevenue, usualCost),
    soldPerDay: product?.soldPerDay ?? null, saleState: sale?.state ?? 'unknown',
    settling: Boolean(sale?.settling),
  };
  out.advice = advise(out);
  return out;
}

const sum = (list) => list.reduce((a, b) => a + b, 0);

function advise({ profit, usualProfit, cost, usualCost, saleState }) {
  if (profit == null) return 'unknown';
  if (profit <= 0 && usualProfit <= 0) return 'loss';
  const cheap = cost <= usualCost * 0.9;
  if (cheap && saleState === 'high' && profit > 0) return 'both';
  if (saleState === 'high' && profit > 0) return 'sell';
  if (cheap && usualProfit > 0) return 'buy';
  if (saleState === 'low' || profit <= 0) return 'wait';
  return 'none';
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

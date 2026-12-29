import { buyTarget, timing } from './timing.js';

/** The auction house keeps a share of each sale: 5% at faction houses, 15% at Blackwater. */
export const saleCut = (faction) => (faction === 'neutral' ? 0.15 : 0.05);

const TRANSMUTE_DAY = [17559, 17560, 17561, 17562, 17563, 17564, 17565, 17566];
/**
 * Hours before a recipe can be used again, by spell. The price feed doesn't carry these.
 * From the game's tooltips as listed by kami-labs.fr and metabot.gg in November 2026.
 */
export const COOLDOWNS = new Map([
  ...TRANSMUTE_DAY.map((spell) => [spell, 23]),
  [17187, 47], // Transmute: Arcanite
  [1317279, 47], // Transmute: Legionite
  [18560, 95], // Mooncloth
  [11479, 1], [11480, 1], // Iron to Gold, Mithril to Truesilver
  [25146, 1 / 6], // Transmute: Elemental Fire
]);

/** Days one craft uses up. Recipes ready again within a day count as one, like those without a cooldown. */
const daysPerCraft = (cooldown) => Math.max(1, (cooldown ?? 0) / 24);

/**
 * How many times an item is likely to be listed without selling for each time it sells.
 * A deposit comes back when the item sells, so only these listings lose theirs.
 */
export function failedListings(saleRate) {
  // Without a figure, assume every other listing sells. The floor keeps very rare sales finite.
  const rate = Math.max(saleRate ?? 0.5, 0.05);
  return (1 - rate) / rate;
}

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

  const failed = failedListings(product?.saleRate);
  const deposit = market.deposits.get(recipe.product) ?? null; // for one item, once the addon has read it
  const lostDeposits = (deposit ?? 0) * recipe.qty * failed;
  const cooldown = COOLDOWNS.get(recipe.spell) ?? null;
  const days = daysPerCraft(cooldown);
  const net = (value, spent) => (value == null || spent == null ? null : value - spent - lostDeposits);
  const profit = net(revenue, cost);
  const targetProfit = net(sellAt == null ? null : sellAt * keep, buyAt);

  const out = {
    spell: recipe.spell, productId: recipe.product, name: recipe.name, productName: product?.name ?? null, profession: recipe.profession, skill: recipe.skill,
    makes: recipe.qty, materials, missing, cost, usualCost, revenue, usualRevenue,
    price: product?.price ?? null, buyAt, sellAt,
    failed, deposit, lostDeposits, cooldown,
    profit, usualProfit: net(usualRevenue, usualCost), targetProfit,
    dailyProfit: profit == null ? null : profit / days, dailyTargetProfit: targetProfit == null ? null : targetProfit / days,
    soldPerDay: product?.soldPerDay ?? null, settling: Boolean(sale?.settling),
  };
  out.advice = advise(out);
  return out;
}

const sum = (list) => list.reduce((a, b) => a + b, 0);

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
    .sort((a, b) => b.dailyProfit - a.dailyProfit);
}

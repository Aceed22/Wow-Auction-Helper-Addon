import { DAY, median, quantile } from './stats.js';
import { patchesFor } from './patches.js';

const WINDOW = 14;
const MIN_DAYS = 5;

// Prices reached on roughly a quarter of recent days: good, but seen often enough to wait for.
export const buyTarget = (prices) => (prices.length < MIN_DAYS ? null : Math.floor(quantile(prices, 0.25)));
export const sellTarget = (prices) => (prices.length < MIN_DAYS ? null : Math.ceil(quantile(prices, 0.75)));

/** Where `price` sits against a list of earlier daily prices. */
export function rate(price, earlier) {
  if (price == null || earlier.length < MIN_DAYS) return { state: 'unknown', usual: median(earlier) };
  const usual = median(earlier);
  const below = earlier.filter((p) => p < price).length / earlier.length;
  let state = 'normal';
  if (below <= 0.2 && price <= usual * 0.95) state = 'low';
  if (below >= 0.8 && price >= usual * 1.05) state = 'high';
  return { state, usual, min: Math.min(...earlier), max: Math.max(...earlier), days: earlier.length };
}

/**
 * Compares an item's price with its last 14 completed days. When a patch
 * touched the item inside that window, only days after the patch count, because
 * prices from before it no longer say what is normal.
 */
export function timing(market, item) {
  const from = market.today - WINDOW * DAY;
  const recent = item.series.filter((p) => p.day >= from);
  const patch = patchesFor(market, item).filter((p) => p.day >= from && p.day <= market.today).sort((a, b) => b.day - a.day)[0];
  const after = patch ? recent.filter((p) => p.day > patch.day) : recent;
  const settling = Boolean(patch) && after.length < MIN_DAYS;
  const used = settling ? recent : after;
  const prices = used.map((p) => p.price);
  return {
    ...rate(item.price, prices), buyAt: buyTarget(prices), sellAt: sellTarget(prices),
    from: used[0]?.day ?? null, patchDate: patch?.date ?? null, settling,
  };
}

/**
 * How often the buy and sell targets were met within a week, replayed over the
 * house's own history: materials for buying, crafted items for selling.
 */
export function targetRecord(market, minSold = 5, ahead = 7) {
  const replay = (ids, target, met) => {
    let cases = 0;
    let reached = 0;
    for (const id of ids) {
      const item = market.items.get(id);
      if (!(item?.soldPerDay >= minSold)) continue;
      const prices = new Map(item.series.map((p) => [p.day, p.price]));
      for (const { day } of item.series) {
        const earlier = span(prices, day - WINDOW * DAY, WINDOW);
        const later = span(prices, day, ahead + 1);
        if (earlier.length < WINDOW - 2 || later.length <= ahead) continue;
        const goal = target(earlier);
        cases++;
        if (later.some((p) => met(p, goal))) reached++;
      }
    }
    return { cases, reached: cases ? reached / cases : null };
  };
  return {
    buy: replay(market.usedIn.keys(), buyTarget, (p, goal) => p <= goal),
    sell: replay(market.madeBy.keys(), sellTarget, (p, goal) => p >= goal),
  };
}

function span(prices, from, days) {
  const out = [];
  for (let n = 0; n < days; n++) {
    const p = prices.get(from + n * DAY);
    if (p != null) out.push(p);
  }
  return out;
}

/**
 * Replays the low/high rating over the house's own history and reports what
 * prices did in the three days after each, so the app can show how far to trust it.
 */
export function trackRecord(market, minSold = 5, ahead = 3) {
  const moves = { low: [], normal: [], high: [] };
  for (const item of market.items.values()) {
    if (!(item.soldPerDay >= minSold)) continue;
    const prices = new Map(item.series.map((p) => [p.day, p.price]));
    for (const { day, price } of item.series) {
      const later = prices.get(day + ahead * DAY);
      if (later == null) continue;
      const earlier = [];
      for (let n = 1; n <= WINDOW; n++) {
        const p = prices.get(day - n * DAY);
        if (p != null) earlier.push(p);
      }
      if (earlier.length < WINDOW - 2) continue;
      moves[rate(price, earlier).state]?.push(later / price - 1);
    }
  }
  return Object.fromEntries(Object.entries(moves).map(([state, m]) => [state, {
    cases: m.length,
    rose: m.length ? m.filter((x) => x > 0).length / m.length : null,
    typical: median(m),
  }]));
}

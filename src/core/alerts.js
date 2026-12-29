// Decides which prices have reached a target and which of those are news.
import { timing } from './timing.js';

const HOUR = 3600;
const MIN_SOLD = 5;
const MIN_SHARE = 0.2; // a material cheaper than this share of the craft's cost barely changes the profit
const MAX_AGE = 3 * HOUR; // older prices may no longer be true
const CLEAR = 0.05; // how far past its target a price must move back before it can alert again
const FORGET = 24 * HOUR; // or how long it must have been off target

/** What to look out for, as a map of 'buy:<id>' or 'sell:<id>' to the item. */
function wanted(market, crafts, { rules, watch, known }) {
  const list = new Map();
  const add = (side, id) => {
    const item = market.items.get(id);
    if (item) list.set(`${side}:${id}`, { side, item });
  };
  if (rules.watch) {
    for (const id of watch) {
      const made = market.madeBy.has(id);
      const used = market.usedIn.has(id);
      if (used || !made) add('buy', id);
      if (made || !used) add('sell', id);
    }
  }
  if (rules.crafts) {
    const sells = (id) => (market.items.get(id)?.soldPerDay ?? 0) >= MIN_SOLD;
    for (const c of crafts) {
      if (!known.has(c.spell) || !sells(c.productId) || !(c.targetProfit > 0 && c.targetProfit >= rules.minProfit)) continue;
      add('sell', c.productId);
      for (const m of c.materials) if (sells(m.id) && m.price * m.count >= c.cost * MIN_SHARE) add('buy', m.id);
    }
  }
  return list;
}

/** Every wanted price that is at its target now, furthest past it first. */
export function atTarget(market, crafts, options) {
  if (!options.rules.on) return [];
  const met = [];
  for (const [key, { side, item }] of wanted(market, crafts, options)) {
    const t = timing(market, item);
    const target = side === 'buy' ? t.buyAt : t.sellAt;
    // Prices from before a patch say little about what is good after it.
    if (target == null || t.settling) continue;
    // An item whose price never moves is always "at" its target, which is not news.
    const good = side === 'buy' ? item.price <= target && item.price < t.usual : item.price >= target && item.price > t.usual;
    if (good) met.push({ key, side, id: item.id, name: item.name, price: item.price, target, usual: t.usual });
  }
  const past = (a) => Math.abs(a.price / a.target - 1);
  return met.sort((a, b) => past(b) - past(a));
}

/**
 * Compares what is at target with what has been announced already.
 * `seen` maps each key to { since, last }: when it reached its target and when
 * it was last there. A price hovering around its target is announced once.
 */
export function newAlerts(market, met, seen) {
  const now = market.ts;
  const next = {};
  const fresh = [];
  for (const a of met) {
    if (!seen[a.key]) fresh.push(a);
    next[a.key] = { since: seen[a.key]?.since ?? now, last: now };
  }
  for (const [key, entry] of Object.entries(seen)) {
    if (next[key] || now - entry.last >= FORGET) continue;
    const [side, id] = key.split(':');
    const item = market.items.get(Number(id));
    const t = item && timing(market, item);
    const cleared = item && (side === 'buy' ? item.price > t.buyAt * (1 + CLEAR) : item.price < t.sellAt * (1 - CLEAR));
    if (!cleared) next[key] = entry;
  }
  return { fresh, seen: next };
}

export const isStale = (market, now = Date.now() / 1000) => now - market.ts > MAX_AGE;

/** The words of one desktop notification covering all of `alerts`. */
export function alertText(alerts, money, show = 4) {
  if (alerts.length === 1) {
    const [a] = alerts;
    return {
      title: a.side === 'buy' ? `Time to buy ${a.name}` : `Time to sell ${a.name}`,
      body: `Now ${money(a.price)}. Your target is ${money(a.target)} or ${a.side === 'buy' ? 'less' : 'more'}.`,
    };
  }
  const lines = alerts.slice(0, show).map((a) => `${a.side === 'buy' ? 'Buy' : 'Sell'} ${a.name}: ${money(a.price)}`);
  if (alerts.length > show) lines.push(`and ${alerts.length - show} more`);
  return { title: `${alerts.length} prices reached their targets`, body: lines.join('\n') };
}

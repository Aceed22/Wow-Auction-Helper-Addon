// Reads patch lines for what they are likely to do to prices, before prices have settled.
import { inGroup } from './patches.js';
import { DAY, mean, median } from './stats.js';

// Replaying November and December 2026, most of a move came within three days,
// and the slower ones were still going after five.
export const WARN_DAYS = 5;
const MIN_SHARE = 0.5; // how much of a craft's cost must have changed for the craft to follow
const MIN_COST_CHANGE = 0.03;
const MOVED = 0.1;

const num = (s) => Number(s.replaceAll(',', ''));

/** Average price in the three days before `day`, or today's price when there is no history. */
function priceBefore(item, day) {
  const before = item.series.filter((p) => p.day >= day - 3 * DAY && p.day < day).map((p) => p.price);
  return mean(before) ?? item.price;
}

/**
 * How a recipe line changes what its product costs to make, as a share of the
 * old cost, or as just +1 or -1 when the materials have no price. Null when the
 * line isn't about materials.
 */
function costChange(market, note, day) {
  const text = note.text;
  if (!/\brequires?\b/i.test(text)) return null;
  const items = note.items.map((id) => market.items.get(id)).filter(Boolean);
  const product = items.find((i) => text.startsWith(i.name)) ?? null;
  if (!product) return null;
  const named = (s) => items.find((i) => i !== product && s.trim().startsWith(i.name));
  let delta = 0;
  let priced = 0;
  let unpriced = 0;
  const counts = [...text.matchAll(/([\d,]+) ([^()\d]+?) \(was ([\d,]+)\b/g)];
  for (const [, now, what, was] of counts) {
    const material = named(what);
    // "requires 5 bolts of silk (was 4 bolts)" names no item but still says more or less.
    if (material) { delta += (num(now) - num(was)) * priceBefore(material, day); priced++; }
    else unpriced += Math.sign(num(now) - num(was));
  }
  const swap = text.match(/\ban? ([^()]+?) \(was (?:an? )?([^()\d]+)\)/) ?? text.match(/\brequires? ([^()\d]+?) (?:to craft )?(?:rather than|instead of) ([^.]+)/);
  if (swap) {
    const [now, was] = [named(swap[1]), named(swap[2])];
    if (now && was) { delta += priceBefore(now, day) - priceBefore(was, day); priced++; }
  }
  if (!priced) return unpriced ? { product, sign: Math.sign(unpriced), share: null } : null;

  const recipe = (market.madeBy.get(product.id) ?? [])[0];
  const cost = recipe && costOf(market, recipe, day);
  if (cost == null) return { product, sign: Math.sign(delta), share: null };
  // The price feed switches to the new recipe at some point, so check which one it has.
  const first = counts.map(([, now, what]) => [num(now), named(what)]).find(([, m]) => m);
  const updated = first ? recipe.reagents.some(([id, n]) => id === first[1].id && n === first[0])
    : swap && recipe.reagents.some(([id]) => id === named(swap[1])?.id);
  const share = delta / (updated ? cost - delta : cost);
  return { product, sign: Math.abs(share) < MIN_COST_CHANGE ? 0 : Math.sign(share), share };
}

function costOf(market, recipe, day) {
  let total = 0;
  for (const [id, count] of recipe.reagents) {
    const item = market.items.get(id);
    if (!item) return null;
    total += priceBefore(item, day) * count;
  }
  return total;
}

const MORE = /\b(can now (?:also )?(?:drop|be (?:found|looted|harvested|gathered|mined|skinned))|now (?:also )?(?:contains?|rewards?|drops?)|drops? more|twice as (?:often|many)|(?:drop|spawn) (?:rate|chance)s?\b[^.]*\bincreased|increased (?:the )?(?:drop|spawn) (?:rate|chance))/i;
const LESS = /\b(no longer (?:contains?|rewards?|drops?|sells?)|drops? less|less often|(?:drop|spawn) (?:rate|chance)s?\b[^.]*\b(?:reduced|decreased|lowered)|(?:reduced|decreased|lowered) (?:the )?(?:drop|spawn) (?:rate|chance))/i;

/** What one line does: [{ item, dir: 1 | -1, kind, share? }]. Empty when it gives no clear direction. */
export function readNote(market, note, day) {
  const text = note.text;
  const items = note.items.map((id) => market.items.get(id)).filter(Boolean);

  const bonus = text.match(/\bchance to (?:also )?(?:contain|yield|grant|drop) (?:an? |\d+ )?(?:bonus |extra |additional )?(.+)/i);
  if (bonus) return items.filter((i) => bonus[1].startsWith(i.name)).map((item) => ({ item, dir: -1, kind: 'supply' }));

  if (note.groups.length) {
    const dir = /\b(increased|more|doubled)\b/i.test(text) ? -1 : /\b(reduced|decreased|lowered|fewer|less|halved)\b/i.test(text) ? 1 : 0;
    if (!dir) return [];
    return [...market.items.values()].filter((i) => note.groups.some((g) => inGroup(i, g))).map((item) => ({ item, dir, kind: 'supply' }));
  }

  const cost = costChange(market, note, day);
  if (cost) return cost.sign ? [{ item: cost.product, dir: cost.sign, kind: 'recipe', share: cost.share }] : [];

  const dir = LESS.test(text) ? 1 : MORE.test(text) ? -1 : 0;
  return dir ? items.map((item) => ({ item, dir, kind: 'supply' })) : [];
}

/** Every item one patch should move, with the crafts that follow from cheaper materials. */
export function patchEffects(market, patch) {
  const effects = new Map();
  for (const note of patch.notes) {
    for (const e of readNote(market, note, patch.day)) {
      const before = effects.get(e.item.id);
      // Two lines pulling in opposite directions leave nothing worth saying.
      if (before && before.dir !== e.dir) before.dir = 0;
      else if (!before) effects.set(e.item.id, { ...e, note: note.text });
    }
  }
  const crafts = new Map();
  for (const recipe of market.recipes) {
    if (effects.has(recipe.product) || crafts.has(recipe.product) || !market.items.has(recipe.product)) continue;
    const cost = costOf(market, recipe, patch.day);
    if (!cost) continue;
    let moved = 0;
    let through = null;
    for (const [id, count] of recipe.reagents) {
      const e = effects.get(id);
      // Dearer materials did not carry through to crafts in past patches, cheaper ones did.
      if (e?.dir !== -1 || e.kind !== 'supply') continue;
      const part = (priceBefore(market.items.get(id), patch.day) * count) / cost;
      moved += part;
      if (!through || part > through.part) through = { part, name: e.item.name, note: e.note };
    }
    if (moved < MIN_SHARE) continue;
    crafts.set(recipe.product, { item: market.items.get(recipe.product), dir: -1, kind: 'material', through: through.name, note: through.note });
  }
  return [...effects.values(), ...crafts.values()].filter((e) => e.dir);
}

/** Warnings for patches recent enough that prices may still be moving, newest patch first. */
export function patchWarnings(market, { minSold = 1, today = market.today } = {}) {
  return market.patches
    .filter((p) => p.day >= today - WARN_DAYS * DAY)
    .map((p) => ({ p, effects: patchEffects(market, p) }))
    .map(({ p, effects }) => ({
      date: p.date, day: p.day, lines: new Set(effects.map((e) => e.note)).size,
      items: effects
        .filter(({ item }) => (item.soldPerDay ?? 0) >= minSold)
        .map(({ item, dir, kind, share, through, note }) => {
          const before = priceBefore(item, p.day);
          const moved = item.price / before - 1;
          return {
            id: item.id, name: item.name, dir, kind, share: share ?? null, through: through ?? null, note,
            before, price: item.price, moved, done: moved * dir >= MOVED, soldPerDay: item.soldPerDay,
          };
        })
        // Biggest markets first: that is where acting early is worth most.
        .sort((a, b) => b.before * b.soldPerDay - a.before * a.soldPerDay),
    }))
    .filter((p) => p.items.length);
}

/**
 * Replays every past patch in this house. An item counts as right when, three
 * days on, it had moved the expected way compared with the typical item, since
 * the whole market drifts too. Falls and rises are counted apart because they
 * have not been equally reliable.
 */
export function warningRecord(market, minSold = 5, ahead = 3) {
  const record = { down: { cases: 0, right: 0, patches: 0 }, up: { cases: 0, right: 0, patches: 0 } };
  for (const p of market.patches) {
    const change = (item) => {
      const after = item.series.find((s) => s.day === p.day + ahead * DAY);
      const before = item.series.filter((s) => s.day >= p.day - 3 * DAY && s.day < p.day);
      return after && before.length >= 2 ? after.price / mean(before.map((s) => s.price)) - 1 : null;
    };
    const sold = [...market.items.values()].filter((i) => i.soldPerDay >= minSold);
    const typical = median(sold.map(change).filter((c) => c != null));
    const seen = new Set();
    for (const { item, dir } of patchEffects(market, p)) {
      const c = item.soldPerDay >= minSold ? change(item) : null;
      if (c == null) continue;
      const side = record[dir < 0 ? 'down' : 'up'];
      if (!seen.has(side)) { seen.add(side); side.patches++; }
      side.cases++;
      if ((c - typical) * dir > 0) side.right++;
    }
  }
  return record;
}

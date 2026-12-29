// Loads one real auction house and prints a summary, to spot a changed feed.
// Behind a proxy, run with NODE_USE_ENV_PROXY=1.
import { loadMarket } from '../src/main/feed.js';
import { rankCrafts, saleCut, priceCraft } from '../src/core/crafts.js';
import { targetRecord, trackRecord, timing } from '../src/core/timing.js';
import { patchesFor, itemsInPatch } from '../src/core/patches.js';
import { formatMoney as m } from '../src/core/money.js';

const { market, problems } = await loadMarket({ region: 'us', set: 'B', faction: 'alliance' });
console.log('problems:', problems);
console.log('items', market.items.size, 'recipes', market.recipes.length, 'patch days', market.patches.length);
const flask = market.items.get(13511);
console.log(flask.name, m(flask.price), timing(market, flask));
for (const p of patchesFor(market, flask)) console.log(p.date, p.change, p.notes.map((n) => n.text));
const c = priceCraft(market, market.madeBy.get(13511)[0], saleCut('alliance'));
console.log('flask cost', m(c.cost), 'profit', m(c.profit), 'buy at', m(c.buyAt), 'sell at', m(c.sellAt), c.advice);
console.log(trackRecord(market), targetRecord(market));
for (const x of rankCrafts(market, 0.05).filter((x) => x.soldPerDay >= 5).slice(0, 15)) {
  console.log(x.name.padEnd(36), m(x.cost).padStart(11), m(x.profit).padStart(11), m(x.targetProfit).padStart(11), x.soldPerDay, x.advice);
}
for (const p of market.patches.slice(0, 4)) console.log(p.date, itemsInPatch(market, p).slice(0, 6));

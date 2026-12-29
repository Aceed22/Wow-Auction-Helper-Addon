import test from 'node:test';
import assert from 'node:assert/strict';
import { alertText, atTarget, isStale, newAlerts } from '../src/core/alerts.js';
import { rankCrafts } from '../src/core/crafts.js';
import { DAY } from '../src/core/stats.js';
import { formatMoney } from '../src/core/money.js';
import { cleanSettings } from '../src/main/settings.js';
import { makeMarket, TODAY } from './helpers.js';

const recipe = { spell: 7, name: 'Flask', product: 1, qty: 1, profession: 'alchemy', skill: 300, reagents: [[2, 10], [3, 1]] };
const wave = (low, high) => Array.from({ length: 20 }, (_, i) => (i % 2 ? low : high));
const rules = { on: true, watch: true, crafts: true, minProfit: 0 };
const build = ({ flask = 250000, herb = 11000, sold } = {}) => makeMarket({
  Flask: { id: 1, prices: wave(200000, 300000), now: flask, sold },
  Herb: { id: 2, prices: wave(10000, 12000), now: herb },
  Vial: { id: 3, prices: wave(100, 120), now: 100 },
  Pebble: { id: 4, prices: wave(50, 50), now: 50 },
}, [recipe]);
const met = (market, options) => atTarget(market, rankCrafts(market, 0.05), { rules, watch: [], known: new Set([7]), ...options }).map((a) => a.key);

test('known recipes alert on the craft and its main materials only', () => {
  assert.deepEqual(met(build()), []);
  assert.deepEqual(met(build({ herb: 10000 })), ['buy:2']); // the vial is cheap too, but hardly matters
  assert.deepEqual(met(build({ flask: 330000 })), ['sell:1']);
  assert.deepEqual(met(build({ flask: 200000 })), []);
  assert.deepEqual(met(build({ herb: 10000 }), { known: new Set() }), []);
  assert.deepEqual(met(build({ herb: 10000, sold: 1 })), []);
  assert.deepEqual(met(build({ herb: 10000 }), { rules: { ...rules, minProfit: 1e6 } }), []);
  assert.deepEqual(met(build({ herb: 10000 }), { rules: { ...rules, on: false } }), []);
});

test('watched items alert without a known recipe, and a price that never moves does not', () => {
  const watched = { known: new Set(), watch: [3, 4, 99] };
  assert.deepEqual(met(build(), watched), ['buy:3']);
  assert.deepEqual(met(build(), { ...watched, rules: { ...rules, watch: false } }), []);
});

test('no alerts while prices settle after a patch', () => {
  const market = build({ herb: 10000 });
  market.patches = [{ day: TODAY - 2 * DAY, date: 'x', notes: [{ text: 'Herb changed', items: [2], groups: [] }] }];
  assert.deepEqual(met(market), []);
});

test('a price is announced once until it moves away or a day passes', () => {
  const run = (herb, hours, seen) => {
    const market = build({ herb });
    market.ts += hours * 3600;
    return newAlerts(market, atTarget(market, rankCrafts(market, 0.05), { rules, watch: [], known: new Set([7]) }), seen);
  };
  let r = run(10000, 0, {});
  assert.equal(r.fresh.length, 1);
  r = run(9900, 1, r.seen);
  assert.equal(r.fresh.length, 0);
  assert.equal(r.seen['buy:2'].since, build().ts);
  const hovering = run(10200, 2, r.seen);
  assert.equal(run(10000, 3, hovering.seen).fresh.length, 0);
  const away = run(11000, 2, r.seen);
  assert.equal(run(10000, 3, away.seen).fresh.length, 1);
  assert.deepEqual(run(10200, 26, r.seen).seen, {});
});

test('several alerts share one notification', () => {
  const a = { side: 'buy', name: 'Herb', price: 10000, target: 10500 };
  assert.deepEqual(alertText([a], formatMoney), { title: 'Time to buy Herb', body: 'Now 1g 00s. Your target is 1g 05s or less.' });
  const many = alertText([a, { ...a, side: 'sell' }, a, a, a, a], formatMoney);
  assert.equal(many.title, '6 prices reached their targets');
  assert.match(many.body, /Sell Herb: 1g 00s\n.*\n.*\nand 2 more$/);
});

test('old saved prices are not news', () => {
  const market = build();
  assert.equal(isStale(market, market.ts + 3600), false);
  assert.equal(isStale(market, market.ts + 4 * 3600), true);
});

test('changing one alert setting keeps the others', () => {
  const s = cleanSettings({ alerts: { minProfit: 5, on: 'yes' } });
  assert.deepEqual(s.alerts, { on: true, watch: true, crafts: true, minProfit: 5, background: true });
  assert.deepEqual(cleanSettings({ alerts: { watch: false } }, s).alerts, { ...s.alerts, watch: false });
  assert.deepEqual(cleanSettings({ watch: [1] }, s).alerts, s.alerts);
});

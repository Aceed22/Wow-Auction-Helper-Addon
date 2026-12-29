import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAY } from '../src/core/stats.js';
import { formatMoney } from '../src/core/money.js';
import { changeAround, linkPatches, parsePatchNotes, patchesFor } from '../src/core/patches.js';
import { buyTarget, rate, sellTarget, targetRecord, timing, trackRecord } from '../src/core/timing.js';
import { failedListings, priceCraft, rankCrafts, saleCut } from '../src/core/crafts.js';
import { flat, makeMarket, TODAY } from './helpers.js';

const html = readFileSync(new URL('./fixtures/hotfixes.html', import.meta.url), 'utf8');
const recipe = { name: 'Flask', product: 1, qty: 1, profession: 'alchemy', skill: 300, reagents: [[2, 20], [3, 1]] };

test('money is shown in gold, silver and copper', () => {
  assert.equal(formatMoney(191660), '19g 16s');
  assert.equal(formatMoney(489), '4s 89c');
  assert.equal(formatMoney(5), '5c');
  assert.equal(formatMoney(-15000), '−1g 50s');
  assert.equal(formatMoney(null), '–');
});

test('patch notes are split by day and keep their section', () => {
  const days = parsePatchNotes(html);
  assert.deepEqual(days.map((d) => d.date).slice(0, 2), ['December 17, 2026', 'December 16, 2026']);
  assert.equal(days[0].day, Date.parse('2026-12-17T00:00Z') / 1000);
  const flask = days.at(-1).notes.find((n) => n.text.startsWith('Flask of Distilled Wisdom'));
  assert.equal(flask.section, 'Professions');
  assert.equal(flask.text, 'Flask of Distilled Wisdom now requires 20 Dreamfoil (was 30) and 6 Icecap (was 10).');
  assert.ok(!days.some((d) => d.notes.some((n) => /^Developers/.test(n.text))));
});

test('patch lines are linked to the items and material groups they name', () => {
  const linked = linkPatches(parsePatchNotes(html), [
    { id: 13511, name: 'Flask of Distilled Wisdom' }, { id: 13463, name: 'Dreamfoil' }, { id: 8836, name: "Arthas' Tears" },
  ]);
  const notes = linked.flatMap((p) => p.notes);
  assert.deepEqual(notes.find((n) => n.text.startsWith('Flask of Distilled')).items, [13511, 13463]);
  assert.ok(notes.find((n) => n.text.includes("Arthas' Tears")).items.includes(8836));
  assert.deepEqual(notes.find((n) => n.text.includes('per node')).groups, ['herbs']);
});

test('a patch reaches crafted items through their materials', () => {
  const market = makeMarket({ Flask: { id: 1, prices: flat(100), now: 100 }, Herb: { id: 2, prices: flat(5), now: 5, cls: 7, sub: 9 }, Vial: { id: 3, prices: flat(1), now: 1 } }, [recipe]);
  market.patches = [{ date: 'x', day: TODAY - 6 * DAY, notes: [{ text: 'herbs', items: [], groups: ['herbs'] }] }];
  assert.equal(patchesFor(market, market.items.get(1)).length, 1);
  assert.equal(patchesFor(market, market.items.get(3)).length, 0);
});

test('price change around a patch leaves out the day itself', () => {
  const series = [100, 100, 100, 999, 50, 50, 50].map((price, i) => ({ day: i * DAY, price }));
  assert.equal(changeAround(series, 3 * DAY), -0.5);
  assert.equal(changeAround(series, 6 * DAY), null);
});

test('prices are rated low, normal or high against recent days', () => {
  const earlier = [100, 102, 98, 101, 99, 100, 103];
  assert.equal(rate(80, earlier).state, 'low');
  assert.equal(rate(100, earlier).state, 'normal');
  assert.equal(rate(97, earlier).state, 'normal'); // lowest yet, but only by 3%
  assert.equal(rate(130, earlier).state, 'high');
  assert.equal(rate(100, [100, 100]).state, 'unknown');
});

test('only days after a patch decide what is normal', () => {
  const prices = [...flat(300, 12), ...flat(200, 8)];
  const market = makeMarket({ Flask: { id: 1, prices, now: 200 } });
  const item = market.items.get(1);
  assert.equal(timing(market, item).usual, 200);
  market.patches = [{ date: 'p', day: TODAY - 7 * DAY, notes: [{ text: '', items: [1], groups: [] }] }];
  const t = timing(market, item);
  assert.deepEqual([t.usual, t.days, t.settling, t.patchDate], [200, 6, false, 'p']);
  for (const day of [TODAY - 2 * DAY, TODAY]) {
    market.patches[0].day = day;
    assert.equal(timing(market, item).settling, true);
  }
});

test('today is not counted as history', () => {
  const market = makeMarket({ Flask: { id: 1, prices: flat(100), now: 500 } });
  assert.equal(market.items.get(1).series.length, 20);
  assert.equal(timing(market, market.items.get(1)).state, 'high');
});

test('a craft is costed after the auction house cut', () => {
  const market = makeMarket({ Flask: { id: 1, prices: flat(1000), now: 1000 }, Herb: { id: 2, prices: flat(30), now: 30 }, Vial: { id: 3, prices: flat(50), now: 50 } }, [recipe]);
  const c = priceCraft(market, recipe, saleCut('alliance'));
  assert.deepEqual([c.cost, c.revenue, c.profit], [650, 950, 300]);
  assert.equal(priceCraft(market, recipe, saleCut('neutral')).profit, 200);
});

test('deposits lost on failed listings come off the profit', () => {
  const market = makeMarket({ Flask: { id: 1, prices: flat(1000), now: 1000 }, Herb: { id: 2, prices: flat(30), now: 30 }, Vial: { id: 3, prices: flat(50), now: 50 } }, [recipe]);
  market.items.get(1).saleRate = 0.25; // three listings expire for each that sells
  assert.equal(priceCraft(market, recipe, 0.05).profit, 300);
  market.deposits.set(1, 10);
  const c = priceCraft(market, recipe, 0.05);
  assert.deepEqual([c.lostDeposits, c.profit, c.usualProfit, c.targetProfit], [30, 270, 270, 270]);
  assert.deepEqual([failedListings(1), failedListings(null), Math.round(failedListings(0))], [0, 1, 19]);
});

test('a craft with a cooldown is ranked by its profit per day', () => {
  const things = { Cloth: { id: 1, prices: flat(1000), now: 1000 }, Shirt: { id: 2, prices: flat(500), now: 500 }, Felt: { id: 3, prices: flat(50), now: 50 } };
  const mooncloth = { ...recipe, spell: 18560, product: 1, reagents: [[3, 1]] };
  const shirt = { ...recipe, spell: 5, product: 2, reagents: [[3, 1]] };
  const [first, second] = rankCrafts(makeMarket(things, [mooncloth, shirt]), 0.05);
  assert.deepEqual([first.spell, second.spell, second.profit], [5, 18560, 900]);
  assert.equal(second.dailyProfit, 900 / (95 / 24));
  assert.equal(first.dailyProfit, first.profit);
});

test('a craft with a missing or short material has no profit figure', () => {
  const things = { Flask: { id: 1, prices: flat(1000), now: 1000 }, Herb: { id: 2, prices: flat(30), now: 30, listed: 19 }, Vial: { id: 3, prices: flat(50), now: 50 } };
  assert.equal(rankCrafts(makeMarket(things, [recipe]), 0.05).length, 0);
  delete things.Vial;
  things.Herb.listed = 500;
  assert.equal(rankCrafts(makeMarket(things, [recipe]), 0.05).length, 0);
});

test('targets sit a quarter of the way in from the best recent prices', () => {
  const prices = [10, 20, 30, 40, 50];
  assert.deepEqual([buyTarget(prices), sellTarget(prices)], [20, 40]);
  assert.equal(buyTarget([10, 20]), null);
});

test('advice follows the buy and sell targets', () => {
  // Herbs move between 20 and 40, flasks between 900 and 1100.
  const wave = (low, high) => Array.from({ length: 20 }, (_, i) => (i % 2 ? low : high));
  const craft = (herb, flask) => {
    const m = makeMarket({ Flask: { id: 1, prices: wave(900, 1100), now: flask }, Herb: { id: 2, prices: wave(20, 40), now: herb }, Vial: { id: 3, prices: flat(50), now: 50 } }, [recipe]);
    return priceCraft(m, recipe, 0.05);
  };
  const c = craft(30, 1000);
  assert.deepEqual([c.buyAt, c.sellAt, c.advice], [450, 1100, 'wait']);
  assert.equal(Math.round(c.targetProfit), 595);
  assert.equal(craft(20, 1000).advice, 'buy');
  assert.equal(craft(30, 1100).advice, 'sell');
  assert.equal(craft(20, 1100).advice, 'both');
  assert.equal(craft(90, 1000).advice, 'wait'); // a loss today, but not at the targets
});

test('a craft that loses money even at its targets is not worth it', () => {
  const m = makeMarket({ Flask: { id: 1, prices: flat(100), now: 100 }, Herb: { id: 2, prices: flat(30), now: 30 }, Vial: { id: 3, prices: flat(50), now: 50 } }, [recipe]);
  assert.equal(priceCraft(m, recipe, 0.05).advice, 'loss');
});

test('target record counts targets met within a week', () => {
  const m = makeMarket({ Flask: { id: 1, prices: [...flat(100, 14), ...flat(50, 14)], now: 50 }, Herb: { id: 2, prices: flat(30, 28), now: 30 }, Vial: { id: 3, prices: flat(50, 28), now: 50, sold: 0 } }, [recipe]);
  const { buy, sell } = targetRecord(m);
  assert.equal(buy.reached, 1);
  assert.ok(sell.cases > 0 && sell.reached < 1);
});

test('track record reports what followed each rating', () => {
  const market = makeMarket({ A: { id: 1, prices: [...flat(100, 14), 50, 50, 50, 100], now: 100 } });
  const { low } = trackRecord(market);
  assert.equal(low.rose, 1 / low.cases);
});

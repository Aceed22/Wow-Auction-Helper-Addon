import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAY } from '../src/core/stats.js';
import { linkPatches, mergePatches, parsePatchNotes } from '../src/core/patches.js';
import { patchEffects, patchWarnings, warningRecord } from '../src/core/warnings.js';
import { newPatches, noticeText } from '../src/core/patch-notice.js';
import { findNotesPages } from '../src/main/feed.js';
import { flat, makeMarket, TODAY } from './helpers.js';

const html = readFileSync(new URL('./fixtures/hotfixes.html', import.meta.url), 'utf8');
const recipe = { name: 'Flask of Distilled Wisdom', product: 1, qty: 1, profession: 'alchemy', skill: 300, reagents: [[2, 20], [3, 6], [4, 1]] };
const things = () => ({
  'Flask of Distilled Wisdom': { id: 1, prices: flat(1000), now: 1000 },
  Dreamfoil: { id: 2, prices: flat(30), now: 30, cls: 7, sub: 9 },
  Icecap: { id: 3, prices: flat(20), now: 20, cls: 7, sub: 9 },
  'Black Lotus': { id: 4, prices: flat(100), now: 100, cls: 7, sub: 9 },
  'Iron Ore': { id: 5, prices: flat(10), now: 10, cls: 7, sub: 7 },
  'Devilsaur Leather': { id: 6, prices: flat(50), now: 50, cls: 7, sub: 6 },
  'Bronze Tube': { id: 7, prices: flat(50), now: 50 },
});

/** Reads one line as if Blizzard had posted it, and lists "name dir" for each effect. */
function effects(text, { day = TODAY, reagents } = {}) {
  const market = makeMarket(things(), [reagents ? { ...recipe, reagents } : recipe]);
  market.patches = linkPatches([{ date: 'p', day, notes: [{ section: 'Professions', text }] }], [...market.items.values()]);
  return market.patches.flatMap((p) => patchEffects(market, p));
}
const short = (list) => list.map((e) => `${e.item.name} ${e.dir}`);

test('a cheaper recipe points down, whichever version the price feed has', () => {
  const line = 'Flask of Distilled Wisdom now requires 20 Dreamfoil (was 30) and 6 Icecap (was 10).';
  const [after] = effects(line);
  const [before] = effects(line, { reagents: [[2, 30], [3, 10], [4, 1]] });
  assert.deepEqual(short([after]), ['Flask of Distilled Wisdom -1']);
  assert.equal(after.share.toFixed(3), (-380 / 1200).toFixed(3));
  assert.equal(before.share.toFixed(3), after.share.toFixed(3));
});

test('a dearer or swapped recipe follows the cost', () => {
  assert.deepEqual(short(effects('Flask of Distilled Wisdom now requires 25 Dreamfoil (was 20).')), ['Flask of Distilled Wisdom 1']);
  assert.deepEqual(short(effects('Flask of Distilled Wisdom now requires a Black Lotus (was Iron Ore).')), ['Flask of Distilled Wisdom 1']);
  assert.deepEqual(short(effects('Bronze Tube now requires 5 bolts of silk (was 4 bolts).')), ['Bronze Tube 1']);
});

test('more herbs per node lowers herbs and the crafts made mostly of them', () => {
  const list = effects('The average number of herbs harvested per node has been increased by 100%.');
  assert.deepEqual(short(list), ['Dreamfoil -1', 'Icecap -1', 'Black Lotus -1', 'Flask of Distilled Wisdom -1']);
  assert.equal(list.at(-1).through, 'Dreamfoil');
});

test('drops coming and going point opposite ways', () => {
  assert.deepEqual(short(effects('No longer rewards Devilsaur Leather.')), ['Devilsaur Leather 1']);
  assert.deepEqual(short(effects('Now contains Devilsaur Leather.')), ['Devilsaur Leather -1']);
  assert.deepEqual(short(effects('High-level herbs (Dreamfoil and Icecap) have a 1-3% chance to also contain 1 bonus Black Lotus.')), ['Black Lotus -1']);
});

test('lines without a clear direction give no warning', () => {
  for (const line of [
    'Fixed a bug that prevented Pattern: Bronze Tube from being learnable.',
    'Bronze Tube now requires Engineering 90 to use (was Engineering 140).',
    'Spectral Iron Ore spawn rate increased.',
    'Devilsaur Leather now has a new icon.',
  ]) assert.deepEqual(short(effects(line)), [], line);
});

test("Blizzard's December notes warn about the flask and then the herbs", () => {
  const market = makeMarket(things(), [recipe]);
  market.patches = linkPatches(parsePatchNotes(html), [...market.items.values()]);
  const on = (date) => patchWarnings(market, { today: Date.parse(`${date}T00:00Z`) / 1000 });
  const flask = on('2026-12-11').find((p) => p.date === 'December 11, 2026').items.find((i) => i.id === 1);
  assert.deepEqual([flask.dir, flask.kind], [-1, 'recipe']);
  const later = on('2026-12-17')[0].items;
  assert.deepEqual(later.map((i) => [i.name, i.kind]).sort(), [['Black Lotus', 'supply'], ['Dreamfoil', 'supply'], ['Flask of Distilled Wisdom', 'material'], ['Icecap', 'supply']]);
  assert.deepEqual(on('2026-12-28'), []);
});

test('a warning says when the price has already moved', () => {
  const list = things();
  list['Devilsaur Leather'].now = 80;
  const market = makeMarket(list, [recipe]);
  market.patches = linkPatches([{ date: 'p', day: TODAY, notes: [{ section: 'Rewards', text: 'No longer rewards Devilsaur Leather or Iron Ore.' }] }], [...market.items.values()]);
  assert.deepEqual(patchWarnings(market)[0].items.map((i) => [i.name, i.done]), [['Devilsaur Leather', true], ['Iron Ore', false]]);
});

test('the record compares past warnings with the rest of the market', () => {
  const list = things();
  list.Dreamfoil.prices = [...flat(30, 10), ...flat(15, 10)];
  const market = makeMarket(list, []);
  market.patches = [{ date: 'p', day: TODAY - 10 * DAY, notes: [{ text: 'Dreamfoil drop rate increased.', items: [2], groups: [] }] }];
  assert.deepEqual(warningRecord(market).down, { cases: 1, right: 1, patches: 1 });
});

test('each patch is announced once, and again only when lines are added', () => {
  const item = { name: 'Dreamfoil', dir: -1, done: false };
  const patch = { date: 'December 17, 2026', lines: 2, items: [item] };
  const [first] = newPatches([patch], []);
  assert.equal(newPatches([patch], [first.key]).length, 0);
  assert.equal(newPatches([{ ...patch, lines: 3 }], [first.key]).length, 1);
  assert.equal(newPatches([{ ...patch, items: [{ ...item, done: true }] }], []).length, 0);
  assert.deepEqual(noticeText(patch), { title: 'The December 17, 2026 patch may move 1 price', body: 'Likely to fall: Dreamfoil.' });
});

test('finds Forever notes pages on the news page and nothing else', () => {
  const links = ['/news/1/wow-forever-hotfixes-january-9-2027', '/news/2/hotfixes-december-21-2026', '/news/3/world-of-warcraft-forever-raids-now-live', '/news/4/wow-forever-spring-content-update-notes', '/news/1/wow-forever-hotfixes-january-9-2027'];
  assert.deepEqual(findNotesPages(links.map((l) => `<a href="${l}">`).join('')).map((u) => u.match(/\d+/)[0]), ['1', '4']);
});

test('a notes page without dates counts from the day it was published', () => {
  const page = '<script>{"datePublished":"2027-01-09T18:00:00+00:00"}</script><section><h2 id="a"><strong>PROFESSIONS</strong></h2><ul><li>Dreamfoil is blue.</li></ul></section>';
  const [p] = parsePatchNotes(page);
  assert.deepEqual([p.date, p.notes], ['January 9, 2027', [{ section: 'PROFESSIONS', text: 'Dreamfoil is blue.' }]]);
  const merged = mergePatches([[p], [{ ...p, notes: [...p.notes, { section: '', text: 'New.' }] }], [{ date: 'x', day: p.day + DAY, notes: [] }]]);
  assert.deepEqual(merged.map((m) => m.notes.length), [0, 2]);
});

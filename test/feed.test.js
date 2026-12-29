import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadMarket } from '../src/main/feed.js';
import { cleanSettings } from '../src/main/settings.js';
import { TODAY } from './helpers.js';

const html = readFileSync(new URL('./fixtures/hotfixes.html', import.meta.url), 'utf8');
const house = { region: 'us', set: 'B', faction: 'horde' };
const answers = {
  items: { ts: TODAY + 60, fields: ['id', 'bkey', 'name', 'q', 'cls', 'sub', 'minp', 'mkt', 'qty', 'sold_per_day'], rows: [[13463, '', 'Dreamfoil', 1, 7, 9, 10, 10, 5, 9]] },
  history: { days: [TODAY], fields: ['minp', 'mkt', 'med', 'qty'], items: { 13463: [[1, 1, 1, 1]] } },
  recipes: { recipes: [], professions: {} },
};
const server = (down = []) => async (url) => {
  const key = Object.keys(answers).find((k) => url.includes(`/v1/${k}`)) ?? (url.endsWith('/en-us/news') ? 'news' : 'notes');
  if (down.includes(key)) return new Response('no', { status: 503 });
  if (key === 'news') return new Response('<a href="/news/24315281/wow-forever-hotfixes-december-18-2026">');
  return new Response(key === 'notes' ? html : JSON.stringify(answers[key]));
};

async function inTempDir(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wah-'));
  try { await fn(dir); } finally { await rm(dir, { recursive: true }); }
}

test('asks for the right auction house and links patch notes', async () => {
  const urls = [];
  const { market, problems } = await loadMarket(house, { fetch: (u) => { urls.push(u); return server()(u); } });
  assert.deepEqual(problems, []);
  assert.ok(urls.some((u) => u.endsWith('/items?region=us&set=B&faction=horde')));
  assert.ok(urls.some((u) => u.endsWith('/history?region=us&house=114')));
  assert.ok(market.patches.length > 0);
});

test('falls back to saved prices and says so', () => inTempDir(async (cacheDir) => {
  await loadMarket(house, { cacheDir, fetch: server() });
  const { market, problems } = await loadMarket(house, { cacheDir, fetch: server(['items']), force: true });
  assert.equal(market.items.size, 1);
  assert.match(problems[0], /last saved prices/);
}));

test('reuses fresh saved data without asking again', () => inTempDir(async (cacheDir) => {
  await loadMarket(house, { cacheDir, fetch: server() });
  await loadMarket(house, { cacheDir, fetch: () => assert.fail('should not download') });
}));

test('works without patch notes but not without prices', async () => {
  const { market, problems } = await loadMarket(house, { fetch: server(['notes']) });
  assert.equal(market.patches.length, 0);
  assert.match(problems[0], /patch notes/);
  await assert.rejects(loadMarket(house, { fetch: server(['items']) }), /503/);
});

test('settings fall back when they are not usable', () => {
  const s = cleanSettings({ region: 'moon', set: 'Z', faction: 'horde', watch: [1, 1, 'x'], patchUrl: 'http://example.com' });
  assert.deepEqual([s.region, s.set, s.faction, s.watch], ['us', 'B', 'horde', [1]]);
  assert.match(s.patchUrl, /^https:\/\/worldofwarcraft\.blizzard\.com/);
});

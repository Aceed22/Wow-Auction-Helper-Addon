import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseSavedVariables, toLua } from '../src/core/lua.js';
import { findGame, installAddon, isInstalled, priceFile, readCharacters, readDeposits, writePrices } from '../src/main/addon.js';

const craft = {
  spell: 17636, name: 'Flask of "Distilled" Wisdom', productName: 'Flask', failed: 0, cooldown: null, productId: 13511, makes: 1, cost: 165100, buyAt: 160000, price: 191660, sellAt: 210000, soldPerDay: 80.96,
  materials: [{ id: 13463, name: "Dream\\foil", count: 20, price: 3801, buyAt: 3700 }, { id: 8925, name: 'Crystal Vial', count: 1, price: 489, buyAt: null }],
};
const prices = { crafts: [craft, { ...craft, spell: 1, buyAt: null }], ts: 1798441200, house: 'Americas Normal Alliance', faction: 'alliance', cut: 0.05 };

async function inGame(fn) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'wow-'));
  const gameDir = path.join(root, '_forever_');
  await mkdir(gameDir);
  try { await fn(gameDir, root); } finally { await rm(root, { recursive: true }); }
}

test('lua data survives a round trip', () => {
  const text = `X = ${toLua({ a: 'quote " slash \\ line\n', b: [1, 2.5, -3], c: true, d: null })}`;
  const x = parseSavedVariables(text).X;
  assert.equal(x.get('a'), 'quote " slash \\ line\n');
  assert.deepEqual([...x.get('b').values()], [1, 2.5, -3]);
  assert.deepEqual([x.get('c'), x.has('d')], [true, false]);
});

test('saved variables are read as data and code is refused', () => {
  const vars = parseSavedVariables('\nDB = {\n["n"] = {\n"a", -- [1]\n"b", -- [2]\n},\n[17636] = 171,\n}\nOther = nil\n');
  assert.equal(vars.DB.get(17636), 171);
  assert.equal(vars.DB.get('n').get(2), 'b');
  assert.throws(() => parseSavedVariables('DB = os.exit()'));
  assert.throws(() => parseSavedVariables('DB = {'));
});

test('the price file leaves out crafts without targets', () => {
  const data = parseSavedVariables(priceFile(prices)).WowAuctionHelperData;
  assert.deepEqual([...data.get('crafts').keys()], [17636]);
  assert.equal(data.get('names').get(13463), 'Dream\\foil');
});

test('finds the game from either folder', () => inGame(async (gameDir, root) => {
  assert.equal(await findGame(root), gameDir);
  assert.equal(await findGame(gameDir), gameDir);
  assert.equal(await findGame(os.tmpdir()), null);
}));

test('installing again keeps the prices already there', () => inGame(async (gameDir) => {
  assert.equal(await isInstalled(gameDir), false);
  await installAddon(gameDir);
  await writePrices(gameDir, prices);
  await installAddon(gameDir);
  const dir = path.join(gameDir, 'Interface', 'AddOns', 'WowAuctionHelper');
  assert.match(await readFile(path.join(dir, 'Data.lua'), 'utf8'), /17636/);
  assert.match(await readFile(path.join(dir, 'WowAuctionHelper.toc'), 'utf8'), /Interface: 16001/);
}));

test('reads known recipes for every account and character', () => inGame(async (gameDir) => {
  assert.deepEqual(await readCharacters(gameDir), []);
  const dir = path.join(gameDir, 'WTF', 'Account', '123#1', 'SavedVariables');
  await mkdir(dir, { recursive: true });
  await mkdir(path.join(gameDir, 'WTF', 'Account', 'SavedVariables'));
  await writeFile(path.join(dir, 'WowAuctionHelper.lua'), 'WowAuctionHelperDB = {\n["characters"] = {\n["P-1"] = {\n["name"] = "Zed",\n["recipes"] = {\n[17636] = 171,\n[17635] = 171,\n},\n},\n["P-2"] = {\n["name"] = "New",\n["recipes"] = {\n},\n},\n},\n["deposits"] = {\n[13511] = 1250,\n},\n}\n');
  assert.deepEqual([...await readDeposits(gameDir)], [[13511, 1250]]);
  assert.deepEqual(await readCharacters(gameDir), [{ id: 'P-1', name: 'Zed', faction: null, recipes: [17636, 17635] }]);
}));

const noLua = spawnSync('lua5.1', ['-v']).error ? 'lua5.1 is not installed' : false;
test('the addon runs in a stand-in for the game client', { skip: noLua }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wah-lua-'));
  try {
    const data = path.join(dir, 'Data.lua');
    await writeFile(data, priceFile(prices));
    execFileSync('lua5.1', [new URL('./addon/run.lua', import.meta.url).pathname, new URL('../addon/WowAuctionHelper/', import.meta.url).pathname, data], { stdio: ['ignore', 'inherit', 'pipe'] });
  } finally { await rm(dir, { recursive: true }); }
});

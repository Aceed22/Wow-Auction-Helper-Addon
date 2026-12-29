// Installs the in-game addon, hands it prices, and reads back which recipes each character knows.
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSavedVariables, toLua } from '../core/lua.js';

const NAME = 'WowAuctionHelper';
const SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../addon', NAME);
const GAME = '_forever_';

const isDir = async (p) => { try { return (await stat(p)).isDirectory(); } catch { return false; } };
const addonDir = (gameDir) => path.join(gameDir, 'Interface', 'AddOns', NAME);

/** Accepts the World of Warcraft folder or the _forever_ folder inside it. */
export async function findGame(picked) {
  for (const dir of [picked, path.join(picked, GAME)]) {
    if (path.basename(dir) === GAME && await isDir(dir)) return dir;
  }
  return null;
}

/** Looks in the places the game is usually installed. */
export async function guessGame(platform = process.platform) {
  const roots = platform === 'darwin'
    ? ['/Applications/World of Warcraft']
    : ['C:\\Program Files (x86)', 'C:\\Program Files', 'C:\\Games', 'C:', 'D:\\Games', 'D:', 'E:\\Games', 'E:'].map((r) => `${r}\\World of Warcraft`);
  for (const root of roots) {
    const found = await findGame(root);
    if (found) return found;
  }
  return null;
}

export const isInstalled = (gameDir) => isDir(addonDir(gameDir));

/** Copies the addon into the game, keeping the price file already there. */
export async function installAddon(gameDir) {
  const target = addonDir(gameDir);
  await mkdir(target, { recursive: true });
  const existing = new Set(await readdir(target));
  for (const file of await readdir(SOURCE)) {
    if (file === 'Data.lua' && existing.has(file)) continue;
    await writeFile(path.join(target, file), await readFile(path.join(SOURCE, file)));
  }
}

/** The price file the addon loads. Money is whole copper. */
export function priceFile({ crafts, ts, house, faction, cut }) {
  const names = new Map();
  const rows = new Map();
  for (const c of crafts) {
    if (c.buyAt == null || c.sellAt == null) continue;
    for (const m of c.materials) names.set(m.id, m.name);
    names.set(c.productId, c.productName);
    rows.set(c.spell, {
      name: c.name, product: c.productId, makes: c.makes, cost: Math.round(c.cost), buyAt: Math.round(c.buyAt),
      price: Math.round(c.price), sellAt: Math.round(c.sellAt), failed: Math.round(c.failed * 100) / 100, cooldown: c.cooldown, sold: Math.round((c.soldPerDay ?? 0) * 10) / 10,
      materials: c.materials.map((m) => ({ id: m.id, count: m.count, price: Math.round(m.price), buyAt: m.buyAt == null ? undefined : Math.round(m.buyAt) })),
    });
  }
  return `-- Written by the WoW Auction Helper desktop app. Prices by Umbral Market, https://umbralmarket.com/forever\nWowAuctionHelperData = ${toLua({ version: 1, updated: ts, house, faction, cut, names, crafts: rows })}\n`;
}

export async function writePrices(gameDir, data) {
  const file = path.join(addonDir(gameDir), 'Data.lua');
  await writeFile(`${file}.tmp`, priceFile(data));
  await rename(`${file}.tmp`, file);
}

/** What the addon has saved, one table for each game account. */
async function readSaved(gameDir) {
  const accounts = path.join(gameDir, 'WTF', 'Account');
  let folders;
  try { folders = await readdir(accounts); } catch { return []; }
  const found = [];
  for (const account of folders) {
    let text;
    try { text = await readFile(path.join(accounts, account, 'SavedVariables', `${NAME}.lua`), 'utf8'); } catch { continue; }
    const db = parseSavedVariables(text).WowAuctionHelperDB;
    if (db) found.push(db);
  }
  return found;
}

/** Deposits the addon has read at an auction house, as item -> copper for one item. */
export async function readDeposits(gameDir) {
  const deposits = new Map();
  for (const db of await readSaved(gameDir)) {
    for (const [id, copper] of db.get('deposits') ?? []) {
      if (Number.isInteger(id) && copper > 0) deposits.set(id, copper);
    }
  }
  return deposits;
}

/** Every character the addon has seen, as [{ id, name, faction, recipes: [spell] }]. */
export async function readCharacters(gameDir) {
  const found = [];
  for (const db of await readSaved(gameDir)) {
    for (const [id, c] of db.get('characters') ?? []) {
      const recipes = [...(c.get('recipes')?.keys() ?? [])].filter(Number.isInteger);
      if (recipes.length) found.push({ id: String(id), name: String(c.get('name') ?? 'Unnamed'), faction: c.get('faction') ?? null, recipes });
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

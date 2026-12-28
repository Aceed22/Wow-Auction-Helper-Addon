import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildMarket } from '../core/market.js';
import { linkPatches, parsePatchNotes } from '../core/patches.js';

const API = 'https://umbralmarket.com/api/forever/v1';
export const PATCH_NOTES_URL = 'https://worldofwarcraft.blizzard.com/en-us/news/24315281/';

const HOUR = 3600_000;
const TIMEOUT = 60_000;

export const RULESETS = { A: 'PvP', B: 'Normal', D: 'Roleplay', E: 'Roleplay PvP' };
const HOUSES = {
  A: { alliance: 110, horde: 113, neutral: 116 },
  B: { alliance: 111, horde: 114, neutral: 117 },
  D: { alliance: 119, horde: 120, neutral: 121 },
  E: { alliance: 123, horde: 124, neutral: 125 },
};
export const houseId = ({ set, faction }) => HOUSES[set][faction];

/**
 * Downloads one resource, or reuses the saved copy while it is younger than
 * `maxAge`. If the download fails, the saved copy is returned with `error` set.
 * Each download replaces the copy before it; nothing older is kept.
 */
async function resource({ name, url, maxAge, check, cacheDir, fetch, force }) {
  const file = cacheDir && path.join(cacheDir, name);
  let saved = null;
  if (file) {
    try { saved = JSON.parse(await readFile(file, 'utf8')); } catch { /* none yet, or unreadable */ }
  }
  if (saved?.url === url && !force && Date.now() - saved.at < maxAge) return { data: saved.data, at: saved.at };
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!res.ok) throw new Error(`the server answered ${res.status}`);
    const text = await res.text();
    const data = url.startsWith(API) ? JSON.parse(text) : text;
    if (!check(data)) throw new Error('the data came back in an unexpected format');
    const at = Date.now();
    if (file) {
      await mkdir(cacheDir, { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify({ url, at, data }));
      await rename(`${file}.tmp`, file);
    }
    return { data, at };
  } catch (err) {
    if (saved?.url === url) return { data: saved.data, at: saved.at, error: err.message };
    throw err;
  }
}

/** Loads prices, history, recipes and patch notes for one auction house. */
export async function loadMarket(house, { cacheDir = null, fetch = globalThis.fetch, force = false, patchUrl = PATCH_NOTES_URL } = {}) {
  const id = houseId(house);
  const get = (name, url, maxAge, check, forced = false) => resource({ name, url, maxAge, check, cacheDir, fetch, force: forced });
  const problems = [];

  const [items, history, recipes, notes] = await Promise.all([
    get(`items-${house.region}-${id}.json`, `${API}/items?region=${house.region}&set=${house.set}&faction=${house.faction}`, HOUR * 0.9, (d) => Array.isArray(d.rows) && d.fields?.includes('mkt'), force),
    get(`history-${house.region}-${id}.json`, `${API}/history?region=${house.region}&house=${id}`, HOUR * 6, (d) => Array.isArray(d.days) && d.fields?.includes('mkt')),
    get('recipes.json', `${API}/recipes`, HOUR * 24, (d) => Array.isArray(d.recipes)),
    // Prices are still useful without patch notes, so this one may fail outright.
    get('patch-notes.json', patchUrl, HOUR * 3, (d) => parsePatchNotes(d).length > 0, force)
      .catch((err) => ({ data: null, error: err.message })),
  ]);

  if (items.error) problems.push(`Couldn't update prices (${items.error}). Showing the last saved prices.`);
  if (history.error) problems.push(`Couldn't update price history (${history.error}).`);
  if (recipes.error) problems.push(`Couldn't update recipes (${recipes.error}).`);
  if (notes.error) problems.push(`Couldn't update patch notes (${notes.error}).`);

  const market = buildMarket({ items: items.data, history: history.data, recipes: recipes.data });
  if (notes.data) market.patches = linkPatches(parsePatchNotes(notes.data), [...market.items.values()]);
  return { market, problems };
}

/** The last seven days of one item, hour by hour. */
export async function loadHourly(house, itemId, fetch = globalThis.fetch) {
  const url = `${API}/history/${itemId}?region=${house.region}&house=${houseId(house)}&period=7d`;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  const data = await res.json();
  const price = data.fields.indexOf('mkt');
  const listed = data.fields.indexOf('qty');
  return data.points.map((p) => ({ day: p[0], price: p[price], listed: p[listed] }));
}

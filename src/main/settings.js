import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PATCH_NOTES_URL, RULESETS } from './feed.js';

const DEFAULTS = { region: 'us', set: 'B', faction: 'alliance', watch: [], patchUrl: PATCH_NOTES_URL, gameDir: null,
  alerts: { on: true, watch: true, crafts: true, minProfit: 10000, background: true } };

function cleanAlerts(input, base) {
  const a = { ...DEFAULTS.alerts, ...base, ...input };
  const flag = (key) => (typeof a[key] === 'boolean' ? a[key] : DEFAULTS.alerts[key]);
  return {
    on: flag('on'), watch: flag('watch'), crafts: flag('crafts'), background: flag('background'),
    minProfit: Number.isFinite(a.minProfit) && a.minProfit >= 0 ? a.minProfit : DEFAULTS.alerts.minProfit,
  };
}

/** Keeps only known settings with usable values; anything else falls back. */
export function cleanSettings(input, base = DEFAULTS) {
  const s = { ...base, ...input };
  return {
    region: ['us', 'eu'].includes(s.region) ? s.region : DEFAULTS.region,
    set: s.set in RULESETS ? s.set : DEFAULTS.set,
    faction: ['alliance', 'horde', 'neutral'].includes(s.faction) ? s.faction : DEFAULTS.faction,
    watch: Array.isArray(s.watch) ? [...new Set(s.watch.filter(Number.isInteger))] : [],
    gameDir: typeof s.gameDir === 'string' ? s.gameDir : null,
    alerts: cleanAlerts(input.alerts, base.alerts),
    patchUrl: /^https:\/\/worldofwarcraft\.blizzard\.com\//.test(s.patchUrl) ? s.patchUrl : DEFAULTS.patchUrl,
  };
}

export async function readSettings(dir) {
  try { return cleanSettings(JSON.parse(await readFile(path.join(dir, 'settings.json'), 'utf8'))); }
  catch { return cleanSettings({}); }
}

export async function writeSettings(dir, settings) {
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'settings.json'), JSON.stringify(settings, null, 2));
}

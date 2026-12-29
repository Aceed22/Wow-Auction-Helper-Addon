import { app, BrowserWindow, dialog, ipcMain, net, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHourly, loadMarket, RULESETS } from './feed.js';
import { findGame, guessGame, installAddon, isInstalled, readCharacters, readDeposits, writePrices } from './addon.js';
import { cleanSettings, readSettings, writeSettings } from './settings.js';
import { itemView, overview, watchView } from '../core/views.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = app.getPath('userData');
const cacheDir = path.join(dataDir, 'prices');
const fetch = (url, options) => net.fetch(url, options);

const REGIONS = { us: 'Americas', eu: 'Europe' };
const FACTIONS = { alliance: 'Alliance', horde: 'Horde', neutral: 'Blackwater' };

let settings;
let market = null;
let win = null;

async function load({ force = false } = {}) {
  const wanted = settings;
  const result = await loadMarket(wanted, { cacheDir, fetch, force, patchUrl: wanted.patchUrl });
  // A slower load for a house the person has since switched away from is dropped.
  if (wanted.region !== settings.region || wanted.set !== settings.set || wanted.faction !== settings.faction) return null;
  market = result.market;
  // If the addon's file can't be read, syncAddon below says so.
  if (wanted.gameDir) market.deposits = await readDeposits(wanted.gameDir).catch(() => new Map());
  const view = overview(market, wanted.faction);
  const addon = await syncAddon(view, wanted);
  return { ...view, problems: [...result.problems, ...addon.problems], watch: watchView(market, settings.watch), addon };
}

/** Gives the installed addon the latest prices and reads which recipes each character knows. */
async function syncAddon(view, house) {
  const { gameDir } = settings;
  const status = { gameDir, installed: false, characters: [], problems: [] };
  if (!gameDir) return status;
  try {
    status.installed = await isInstalled(gameDir);
    if (!status.installed) return status;
    if (view) {
      await installAddon(gameDir); // keeps the addon in step with this version of the app
      await writePrices(gameDir, {
        crafts: view.crafts, ts: view.ts, cut: view.cut, faction: house.faction,
        house: `${REGIONS[house.region]} ${RULESETS[house.set]} ${FACTIONS[house.faction]}`,
      });
    }
  } catch (err) {
    status.problems.push(`Couldn't update the in-game addon (${err.message}).`);
  }
  try { status.characters = await readCharacters(gameDir); }
  catch (err) { status.problems.push(`Couldn't read your characters' recipes (${err.message}).`); }
  return status;
}

/** Installs the addon, asking for the game folder when it isn't where it usually is. */
async function install({ choose = false } = {}) {
  let gameDir = choose ? null : settings.gameDir ?? await guessGame();
  if (gameDir) gameDir = await findGame(gameDir);
  if (!gameDir) {
    const picked = await dialog.showOpenDialog(win, { title: 'Choose your World of Warcraft folder', properties: ['openDirectory'] });
    if (picked.canceled) return null;
    gameDir = await findGame(picked.filePaths[0]);
    if (!gameDir) throw new Error('that folder doesn’t contain WoW: Forever. Choose the World of Warcraft folder that has _forever_ inside it');
  }
  await installAddon(gameDir);
  settings = cleanSettings({ gameDir }, settings);
  await writeSettings(dataDir, settings);
  return syncAddon(market && overview(market, settings.faction), settings);
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try { return { ok: true, value: await fn(...args) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
}

handle('start', () => ({ settings, rulesets: RULESETS }));
handle('load', (options) => load({ force: options?.force === true }));
handle('settings', async (change) => {
  settings = cleanSettings(change, settings);
  await writeSettings(dataDir, settings);
  return settings;
});
handle('watch', () => (market ? watchView(market, settings.watch) : []));
handle('item', (id) => (market ? itemView(market, id, settings.faction) : null));
handle('addon', () => syncAddon(null, settings));
handle('install', install);
handle('hourly', (id) => loadHourly(settings, Number(id), fetch));

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 820, minHeight: 560,
    backgroundColor: '#14171c', autoHideMenuBar: true, title: 'WoW Auction Helper',
    webPreferences: { preload: path.join(here, 'preload.cjs') },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(here, '../ui/index.html'));
}

app.whenReady().then(async () => {
  settings = await readSettings(dataDir);
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

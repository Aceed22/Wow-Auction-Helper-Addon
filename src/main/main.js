import { app, BrowserWindow, dialog, ipcMain, net, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAlerts } from './alerts.js';
import { houseId, loadHourly, loadMarket, RULESETS } from './feed.js';
import { findGame, guessGame, installAddon, isInstalled, readCharacters, readDeposits, writePrices } from './addon.js';
import { announcePatches } from './patch-notice.js';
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
let alerts;
let crafts = [];
let characters = [];
let checking = null; // the background check in progress, if any
let lastNews = null;
let loading = 0;
let opening = null; // what a clicked notification asked a new window to show

const CHECK_EVERY = 15 * 60_000; // prices are only downloaded again once they are about an hour old

async function load(options) {
  loading++;
  try { return await loadHouse(options); } finally { loading--; }
}

async function loadHouse({ force = false } = {}) {
  const wanted = settings;
  const result = await loadMarket(wanted, { cacheDir, fetch, force, patchUrl: wanted.patchUrl });
  // A slower load for a house the person has since switched away from is dropped.
  if (wanted.region !== settings.region || wanted.set !== settings.set || wanted.faction !== settings.faction) return null;
  market = result.market;
  // If the addon's file can't be read, syncAddon below says so.
  if (wanted.gameDir) market.deposits = await readDeposits(wanted.gameDir).catch(() => new Map());
  const view = overview(market, wanted.faction);
  crafts = view.crafts;
  const addon = await syncAddon(view, wanted);
  announcePatches(view.warnings, { dataDir, notify: alerts.notify }).catch((err) => console.error('Patch notification failed:', err.message));
  return { ...view, problems: [...result.problems, ...addon.problems], watch: watchView(market, settings.watch), addon, alerts: await checkAlerts() };
}

async function checkAlerts(quiet = false) {
  if (!market) return [];
  return alerts.check({
    market, crafts, quiet, house: `${settings.region}-${houseId(settings)}`,
    options: { rules: settings.alerts, watch: settings.watch, known: new Set(characters.flatMap((c) => c.recipes)) },
  });
}

/** Loads newer prices without being asked, whether or not the window is open. */
async function backgroundCheck() {
  if (loading || checking) return;
  checking = load().catch(() => null); // offline with nothing saved: the next check tries again
  const result = await checking;
  checking = null;
  const news = result && JSON.stringify([result.ts, result.problems]);
  if (news && news !== lastNews) win?.webContents.send('updated');
  lastNews = news;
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
  try { status.characters = characters = await readCharacters(gameDir); }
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

handle('start', () => {
  const open = opening;
  opening = null;
  return { settings, rulesets: RULESETS, open, hasTray: process.platform !== 'darwin' };
});
handle('load', async (options) => {
  await checking;
  return load({ force: options?.force === true });
});
handle('settings', async (change) => {
  settings = cleanSettings(change, settings);
  await writeSettings(dataDir, settings);
  return settings;
});
handle('watch', () => (market ? watchView(market, settings.watch) : []));
handle('item', (id) => (market ? itemView(market, id, settings.faction) : null));
handle('addon', () => syncAddon(null, settings));
handle('install', install);
handle('alerts', () => checkAlerts(true));
handle('test-alert', () => alerts.notify({ title: 'Price alerts are working', body: 'You will see a message like this when a price reaches its target.' }));
handle('hourly', (id) => loadHourly(settings, Number(id), fetch));

/** Brings the window forward. A notification passes what to show: an item's id, 'patches', or null for the Alerts screen. */
function openWindow(show) {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (show !== undefined) win.webContents.send('open', show);
    return;
  }
  opening = show === undefined ? null : { item: show };
  createWindow();
}

function createWindow() {
  alerts.unhide();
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

// Windows shows notifications only for an app id it knows: the installer registers this one.
app.setAppUserModelId(app.isPackaged ? 'com.aceed22.wowauctionhelper' : process.execPath);

// Opening the app while it is in the tray should show that one, not start a second.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (alerts) openWindow(); });
  app.whenReady().then(async () => {
    settings = await readSettings(dataDir);
    alerts = await createAlerts({ dir: dataDir, open: openWindow, quit: () => app.quit() });
    createWindow();
    setInterval(backgroundCheck, CHECK_EVERY);
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', async () => {
    if (process.platform === 'darwin') return;
    const { on, background } = settings.alerts;
    if (!(on && background && await alerts.hide())) app.quit();
  });
}

import { app, BrowserWindow, ipcMain, net, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHourly, loadMarket, RULESETS } from './feed.js';
import { cleanSettings, readSettings, writeSettings } from './settings.js';
import { itemView, overview, watchView } from '../core/views.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = app.getPath('userData');
const cacheDir = path.join(dataDir, 'prices');
const fetch = (url, options) => net.fetch(url, options);

let settings;
let market = null;
let win = null;

async function load({ force = false } = {}) {
  const wanted = settings;
  const result = await loadMarket(wanted, { cacheDir, fetch, force, patchUrl: wanted.patchUrl });
  // A slower load for a house the person has since switched away from is dropped.
  if (wanted.region !== settings.region || wanted.set !== settings.set || wanted.faction !== settings.faction) return null;
  market = result.market;
  return { ...overview(market, wanted.faction), problems: result.problems, watch: watchView(market, settings.watch) };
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

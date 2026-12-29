// Shows price alerts, and keeps checking from the tray once the window is closed.
import { Menu, Notification, Tray } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alertText, atTarget, isStale, newAlerts } from '../core/alerts.js';
import { formatMoney } from '../core/money.js';

const ICON = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tray.png');

/** `open(itemId)` brings the window forward, on one item or on the Alerts screen. */
export async function createAlerts({ dir, open, quit }) {
  const file = path.join(dir, 'alerts.json');
  const shown = new Set(); // a notification that is garbage collected stops answering clicks
  let state = { houses: {}, toldAboutTray: false };
  let tray = null;
  try { state = { ...state, ...JSON.parse(await readFile(file, 'utf8')) }; } catch { /* none yet, or unreadable */ }

  const save = async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(state));
  };

  function notify({ title, body }, itemId = null) {
    if (!Notification.isSupported()) return false;
    const note = new Notification({ title, body });
    shown.add(note);
    note.on('click', () => { shown.delete(note); open(itemId); });
    note.on('close', () => shown.delete(note));
    note.show();
    return true;
  }

  return {
    notify,

    /**
     * Returns every price at its target and announces the new ones. With `quiet`
     * they are only listed, because the person is looking at the app already.
     */
    async check({ market, crafts, house, options, quiet = false }) {
      const met = atTarget(market, crafts, options);
      // The list still shows old saved prices, but nobody should be told to act on them.
      if (!isStale(market)) {
        const { fresh, seen } = newAlerts(market, met, state.houses[house] ?? {});
        state.houses[house] = seen;
        if (fresh.length && !quiet) notify(alertText(fresh, formatMoney), fresh.length === 1 ? fresh[0].id : null);
        await save();
      }
      return met.map((a) => ({ ...a, since: state.houses[house]?.[a.key]?.since ?? null }));
    },

    /** Moves the app to the tray. Returns false where there is no tray to put it in. */
    async hide() {
      try {
        tray ??= new Tray(ICON);
        tray.setToolTip('WoW Auction Helper: checking prices');
        tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open', click: () => open() }, { label: 'Quit', click: quit }]));
        tray.on('click', () => open());
      } catch { return false; }
      if (!state.toldAboutTray) {
        state.toldAboutTray = true;
        notify({ title: 'Still checking prices', body: 'WoW Auction Helper keeps running for your price alerts. To stop it, use its icon near the clock.' });
        await save();
      }
      return true;
    },

    unhide() { tray?.destroy(); tray = null; },
  };
}

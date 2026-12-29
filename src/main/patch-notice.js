// Tells the person once about each patch that should move prices.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { newPatches, noticeText } from '../core/patch-notice.js';

/** `notify(message, show)` shows a notification that opens the `show` screen when clicked. */
export async function announcePatches(warnings, { dataDir, notify }) {
  const file = path.join(dataDir, 'patches-announced.json');
  let seen = [];
  try { seen = JSON.parse(await readFile(file, 'utf8')); } catch { /* nothing announced yet */ }
  const fresh = newPatches(warnings, seen);
  if (!fresh.length) return;
  await mkdir(dataDir, { recursive: true });
  await writeFile(file, JSON.stringify([...seen, ...fresh.map((p) => p.key)].slice(-50)));
  for (const patch of fresh) notify(noticeText(patch), 'patches');
}

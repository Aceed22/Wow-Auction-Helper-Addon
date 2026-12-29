import { DAY, mean } from './stats.js';

// Sections whose lines name items without changing supply, demand or recipes.
const IGNORED = new Set(['classes', 'dungeons and raids', 'dungeons', 'raids', 'player versus player', 'holidays', 'races']);

// Lines about a whole kind of material rather than named items.
const GROUPS = [
  { key: 'herbs', test: /\bherbs\b.*\b(per node|harvested|gathered)\b/i, match: (i) => i.cls === 7 && i.sub === 9 },
  { key: 'ore', test: /\b(ore|minerals?)\b.*\b(per node|per vein|mined)\b/i, match: (i) => i.cls === 7 && i.sub === 7 },
  { key: 'leather', test: /\b(leather|hides)\b.*\b(per skin|skinned|skinning)\b/i, match: (i) => i.cls === 7 && i.sub === 6 },
  { key: 'cloth', test: /\bcloth\b.*\b(drop rate|drops? (more|less))\b/i, match: (i) => i.cls === 7 && i.sub === 5 },
];

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: '–', mdash: '—' };

function toText(html) {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&(\w+);/g, (all, n) => ENTITIES[n] ?? all)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses a Blizzard notes page into [{ day, date, notes: [{ section, text }] }].
 * Hotfix pages have one entry per dated heading. A page without those, such as
 * the notes for a content update, becomes one entry on the day it was published.
 */
export function parsePatchNotes(html) {
  const heading = /<p>\s*<strong>\s*(?:<span[^>]*>)?\s*([A-Z][a-z]+ \d{1,2}, 20\d\d)\s*(?:<\/span>)?\s*<\/strong>\s*<\/p>/g;
  const marks = [...html.matchAll(heading)];
  if (!marks.length) return wholePage(html);
  return marks.map((m, i) => {
    const start = m.index + m[0].length;
    const body = html.slice(start, marks[i + 1]?.index ?? endOfArticle(html, start));
    return { date: m[1], day: Date.parse(`${m[1]} UTC`) / 1000, notes: parseNotes(body) };
  });
}

function wholePage(html) {
  const published = html.match(/"datePublished":\s*"(\d{4}-\d\d-\d\d)/)?.[1];
  const start = html.indexOf('<section');
  if (!published || start === -1) return [];
  const notes = parseNotes(html.slice(start, endOfArticle(html, start)));
  if (!notes.length) return [];
  const day = Date.parse(`${published}T00:00Z`) / 1000;
  const date = new Date(day * 1000).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
  return [{ date, day, notes }];
}

/** Joins the entries of several pages, newest first, keeping one entry per day. */
export function mergePatches(lists) {
  const days = new Map();
  for (const p of lists.flat()) {
    const same = days.get(p.day);
    if (!same) { days.set(p.day, { ...p, notes: [...p.notes] }); continue; }
    const known = new Set(same.notes.map((n) => n.text));
    same.notes.push(...p.notes.filter((n) => !known.has(n.text)));
  }
  return [...days.values()].sort((a, b) => b.day - a.day);
}

function endOfArticle(html, from) {
  const end = html.indexOf('</section>', from);
  return end === -1 ? html.length : end;
}

function parseNotes(body) {
  const notes = [];
  let section = '';
  // Each <li> is read up to the next list tag, so a parent line such as
  // "Alchemy" is not glued to the first change listed under it.
  for (const [, , title, line] of body.matchAll(/<(p|h[2-4])\b[^>]*>\s*<strong>([\s\S]*?)<\/strong>\s*<\/\1>|<li[^>]*>([\s\S]*?)(?=<\/?(?:li|ul|ol)\b)/g)) {
    if (title !== undefined) { section = toText(title); continue; }
    if (/^\s*<strong>[^<]*<\/strong>\s*$/.test(line)) continue;
    const text = toText(line);
    if (text && !/^developers?['s]* notes?/i.test(text)) notes.push({ section, text });
  }
  return notes;
}

/** Adds `items` (ids named in the line) and `groups` to every note that could move prices. */
export function linkPatches(patches, items) {
  const names = new Map();
  let longest = 1;
  for (const item of items) {
    names.set(item.name, item.id);
    longest = Math.max(longest, item.name.split(' ').length);
  }
  return patches.map((p) => ({
    ...p,
    notes: p.notes
      .filter((n) => !IGNORED.has(n.section.toLowerCase()))
      .map((n) => ({
        ...n,
        items: findNames(n.text, names, longest),
        groups: GROUPS.filter((g) => g.test.test(n.text)).map((g) => g.key),
      }))
      .filter((n) => n.items.length || n.groups.length),
  })).filter((p) => p.notes.length);
}

// A capitalised word in front usually means a longer name: "Spectral Iron Ore"
// is not Iron Ore. These words can start a line without being part of a name.
const OPENERS = /^(the|an?|all|both|each|every|and|or|now|no|some|players?|fixed|added|removed|changed|reduced|increased|decreased|lowered|raised|corrected|doubled|halved|reverted|disabled|restored|renamed)$/i;

function insideLongerName(before) {
  return /^[A-Z][\w'-]*$/.test(before ?? '') && !OPENERS.test(before);
}

function findNames(text, names, longest) {
  const words = text.split(' ');
  const found = new Set();
  for (let i = 0; i < words.length; i++) {
    if (insideLongerName(words[i - 1])) continue;
    for (let len = Math.min(longest, words.length - i); len > 0; len--) {
      const phrase = words.slice(i, i + len).join(' ').replace(/^[("]+|[)".,;:!]+$/g, '');
      const id = names.get(phrase);
      if (id !== undefined) { found.add(id); i += len - 1; break; }
    }
  }
  return [...found];
}

export const inGroup = (item, key) => GROUPS.find((g) => g.key === key).match(item);
const touches = (note, item) => note.items.includes(item.id) || note.groups.some((g) => inGroup(item, g));

/** Patch notes that bear on an item directly or through a material it is made from. */
export function patchesFor(market, item) {
  const materials = (market.madeBy.get(item.id) ?? [])
    .flatMap((r) => r.reagents.map(([id]) => market.items.get(id)))
    .filter(Boolean);
  const related = [item, ...materials];
  return market.patches
    .map((p) => {
      // When a patch names the item itself, lines that only share a material add noise.
      const direct = p.notes.filter((n) => n.items.includes(item.id));
      const notes = direct.length ? direct : p.notes.filter((n) => related.some((i) => touches(n, i)));
      return { date: p.date, day: p.day, notes };
    })
    .filter((p) => p.notes.length)
    .map((p) => ({ ...p, change: changeAround(item.series, p.day) }));
}

/** Items a patch day touches, biggest price move first. */
export function itemsInPatch(market, patch, minSold = 5) {
  const ids = new Set(patch.notes.flatMap((n) => n.items));
  const groups = [...new Set(patch.notes.flatMap((n) => n.groups))];
  const out = [];
  for (const item of market.items.values()) {
    if (!ids.has(item.id) && !(item.soldPerDay >= minSold && groups.some((g) => inGroup(item, g)))) continue;
    out.push({ id: item.id, name: item.name, change: changeAround(item.series, patch.day) });
  }
  return out.sort((a, b) => Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0));
}

/**
 * Average price in the three days after a patch day against the three before.
 * The day itself is left out because it mixes both. Needs two days each side.
 */
export function changeAround(series, day) {
  const pick = (from, to) => series.filter((p) => p.day >= from && p.day <= to).map((p) => p.price);
  const before = pick(day - 3 * DAY, day - DAY);
  const after = pick(day + DAY, day + 3 * DAY);
  if (before.length < 2 || after.length < 2) return null;
  return mean(after) / mean(before) - 1;
}

import { el, percent } from './dom.js';
import { priceChart } from './chart.js';
import { alertsScreen } from './alerts.js';
import { formatMoney as money } from '../core/money.js';

const $ = (id) => document.getElementById(id);
const TABS = { crafts: 'Crafts', materials: 'Materials', watch: 'Watchlist', alerts: 'Alerts', patches: 'Patch notes', addon: 'In-game addon' };
const ADVICE = {
  both: 'Buy, craft and sell now', buy: 'Buy materials now', sell: 'Sell any you have now', wait: 'Wait for a better price',
  loss: 'Not worth crafting', unknown: 'Too little history',
};
const STATE = { low: 'Low', normal: 'Normal', high: 'High', unknown: 'Too little history' };
const PAGE = 100;

let settings;
let data = null;
let tab = 'crafts';
let openItem = null;
let loadCount = 0;
// Crafts with a cooldown are ordered by what they earn for each day of it.
const PER_DAY = { profit: 'dailyProfit', targetProfit: 'dailyTargetProfit' };
const filter = { profession: '', minSold: 5, profitable: true, state: '', knownBy: null };
const sort = { crafts: ['profit', -1], materials: ['soldPerDay', -1], watch: ['name', 1], warnings: ['weight', -1] };

const signed = (v) => el('span', { class: v > 0 ? 'up' : v < 0 ? 'down' : null }, money(v));
const hours = (h) => (h < 1 ? `${Math.round(h * 60)} min` : `${h} h`);
const craftProfit = (c, key) => [signed(c[key]), c.cooldown > 24 && c[key] != null && el('div', { class: 'soft small' }, `${money(c[PER_DAY[key]])} a day`)];
const perDay = (v) => (v == null ? '–' : v >= 10 ? Math.round(v).toLocaleString() : v.toFixed(1));
const itemLink = (id, name) => el('button', { class: 'link', type: 'button', onclick: () => showItem(id) }, name);

// ---------- loading ----------

async function load(force = false) {
  const mine = ++loadCount;
  $('refresh').disabled = true;
  $('age').textContent = 'Updating prices…';
  $('view').classList.toggle('loading', Boolean(data));
  if (!data) $('view').replaceChildren(el('p', { class: 'empty soft' }, 'Loading prices for this auction house.'));
  try {
    const next = await window.api.load(force);
    if (mine !== loadCount || !next) return;
    data = next;
    showKnownFirst();
    showProblems(data.problems);
    await render();
  } catch (err) {
    if (mine !== loadCount) return;
    showProblems([`Couldn't load prices (${err.message}). Check your internet connection, then press Refresh.`]);
    if (!data) $('view').replaceChildren(el('p', { class: 'empty soft' }, 'No prices to show yet.'));
  } finally {
    if (mine === loadCount) {
      $('refresh').disabled = false;
      $('view').classList.remove('loading');
      showAge();
    }
  }
}

// Once the addon has reported some recipes, those are what the person wants to see first.
function showKnownFirst() {
  if (filter.knownBy === null && data.addon.characters.length) filter.knownBy = 'any';
}

function showProblems(list) {
  $('problems').hidden = !list.length;
  $('problems').replaceChildren(...list.map((t) => el('div', {}, t)));
}

function showAge() {
  if (!data) { $('age').textContent = ''; return; }
  const minutes = Math.max(0, Math.round((Date.now() - data.ts * 1000) / 60000));
  const age = minutes < 90 ? `${minutes} min` : minutes < 2880 ? `${Math.round(minutes / 60)} hours` : `${Math.round(minutes / 1440)} days`;
  $('age').textContent = `Prices from ${age} ago`;
}

// ---------- screens ----------

async function render() {
  $('tabs').replaceChildren(...Object.entries(TABS).map(([key, name]) => el('button', {
    type: 'button', 'aria-current': key === tab && openItem == null ? 'page' : null,
    onclick: () => { tab = key; openItem = null; render(); scrollTo(0, 0); },
  }, name)));
  if (!data) return;
  if (openItem != null) return renderItem(openItem);
  $('view').replaceChildren(...['crafts', 'materials', 'watch'].includes(tab) ? patchBanner() : [], ...{ crafts, materials, watch, alerts, patches, addon }[tab]());
}

function check(label, key, onchange) {
  return el('label', {}, el('input', { type: 'checkbox', checked: filter[key], onchange: (e) => { filter[key] = e.target.checked; onchange(); } }), label);
}

function minSold(onchange) {
  return el('label', {}, 'Sold per day, at least',
    el('input', { type: 'number', min: 0, value: filter.minSold, oninput: (e) => { filter.minSold = Number(e.target.value) || 0; onchange(); } }));
}

function crafts() {
  const holder = el('div', { class: 'panel table' });
  const names = Object.entries(data.professions).filter(([key]) => data.crafts.some((c) => c.profession === key));
  const columns = [
    ['name', 'Craft', (c) => [itemLink(c.productId, c.name), c.cooldown && el('div', { class: 'soft small' }, `${hours(c.cooldown)} cooldown`)]],
    ['advice', 'What to do', (c) => [ADVICE[c.advice], fallingMaterial(c)], 'text'],
    ['cost', 'Materials now', (c) => money(c.cost)],
    ['buyAt', 'Buy at', (c) => money(c.buyAt)],
    ['price', 'Sells for', (c) => money(c.price)],
    ['sellAt', 'Sell at', (c) => money(c.sellAt)],
    ['profit', 'Profit now', (c) => craftProfit(c, 'profit')],
    ['targetProfit', 'At targets', (c) => craftProfit(c, 'targetProfit')],
    ['soldPerDay', 'Sold per day', (c) => perDay(c.soldPerDay)],
  ];
  const { characters } = data.addon;
  let known;
  const pickKnown = () => {
    const who = characters.filter((c) => filter.knownBy === 'any' || c.id === filter.knownBy);
    known = filter.knownBy && who.length ? new Set(who.flatMap((c) => c.recipes)) : null;
  };
  pickKnown();
  const update = () => fill(holder, 'crafts', columns, data.crafts.filter((c) => (c.soldPerDay ?? 0) >= filter.minSold
    && (!known || known.has(c.spell))
    && (!filter.profession || c.profession === filter.profession)
    && (!filter.profitable || c.profit > 0 || c.targetProfit > 0)),
  'No crafts match. Try lowering the sales figure or including crafts that lose money.');
  update();
  return [
    el('h1', {}, 'What to craft'),
    el('p', { class: 'soft' }, `Profit for one craft after the ${Math.round(data.cut * 100)}% auction house cut. Crafts with a cooldown over a day are ordered by profit per day. ${depositsText()} ${targetsText()}`),
    el('div', { class: 'filters' },
      characters.length > 0 && el('select', { 'aria-label': 'Known by', onchange: (e) => { filter.knownBy = e.target.value; pickKnown(); update(); } },
        [['any', 'Recipes my characters know'], ...characters.map((c) => [c.id, `Recipes ${c.name} knows`]), ['', 'All recipes']]
          .map(([v, t]) => el('option', { value: v, selected: v === (filter.knownBy ?? '') }, t))),
      el('select', { 'aria-label': 'Profession', onchange: (e) => { filter.profession = e.target.value; update(); } },
        el('option', { value: '' }, 'All professions'), names.map(([key, name]) => el('option', { value: key, selected: key === filter.profession }, name))),
      minSold(update), check('Worth crafting only', 'profitable', update)),
    holder,
  ];
}

function depositsText() {
  const read = data.crafts.filter((c) => c.deposit != null).length;
  return read
    ? `The deposits you are likely to lose on listings that don’t sell are taken off for the ${read.toLocaleString()} crafts whose deposit the addon has read.`
    : 'Deposits aren’t counted yet: with the addon on, visit an auction house, type /reload, then press Refresh here.';
}

function targetsText() {
  const { buy, sell } = data.targets;
  if (buy.cases < 100 || sell.cases < 100) return '';
  return `Buy and sell targets are prices seen on about a quarter of recent days. So far in this auction house, items reached their sell target within a week ${Math.round(sell.reached * 100)}% of the time, and materials reached their buy target ${Math.round(buy.reached * 100)}% of the time.`;
}

const priceColumns = [
  ['name', 'Item', (i) => itemLink(i.id, i.name)],
  ['state', 'Price is', (i) => STATE[i.state], 'text'],
  ['price', 'Now', (i) => money(i.price)],
  ['usual', 'Usual', (i) => money(i.usual)],
  ['buyAt', 'Buy at or below', (i) => money(i.buyAt)],
  ['change', 'Against usual', (i) => percent(i.usual ? i.price / i.usual - 1 : null)],
  ['listed', 'Listed', (i) => i.listed.toLocaleString()],
  ['soldPerDay', 'Sold per day', (i) => perDay(i.soldPerDay)],
];
const withChange = (list) => list.map((i) => ({ ...i, change: i.usual ? i.price / i.usual - 1 : null }));

function materials() {
  const holder = el('div', { class: 'panel table' });
  const rows = withChange(data.materials);
  const update = () => fill(holder, 'materials', priceColumns, rows.filter((i) => (i.soldPerDay ?? 0) >= filter.minSold && (!filter.state || i.state === filter.state)), 'No materials match these filters.');
  update();
  return [
    el('h1', {}, 'When to buy materials'),
    el('p', { class: 'soft' }, 'Usual is the middle price over the last 14 days, or since the last patch that affected the item.'),
    el('div', { class: 'filters' },
      el('select', { 'aria-label': 'Price level', onchange: (e) => { filter.state = e.target.value; update(); } },
        [['', 'Any price'], ['low', 'Low prices only'], ['high', 'High prices only']].map(([v, t]) => el('option', { value: v, selected: v === filter.state }, t))),
      minSold(update)),
    holder,
  ];
}

function watch() {
  const holder = el('div', { class: 'panel table' });
  fill(holder, 'watch', priceColumns, withChange(data.watch), 'Your watchlist is empty. Open any item and press Watch to add it.');
  return [el('h1', {}, 'Watchlist'), holder];
}

const alerts = () => alertsScreen({
  list: data.alerts, rules: settings.alerts, hasTray, itemLink, knowsRecipes: data.addon.characters.length > 0,
  change: async (change) => {
    settings = await window.api.settings({ alerts: change });
    data.alerts = await window.api.alerts();
    if (tab === 'alerts' && openItem == null) render();
  },
});

// ---------- patch warnings ----------

const KIND = {
  recipe: (w) => (w.share == null ? `Needs ${w.dir < 0 ? 'fewer' : 'more'} materials` : `Costs about ${Math.round(Math.abs(w.share) * 100)}% ${w.dir < 0 ? 'less' : 'more'} to make`),
  supply: (w) => (w.dir < 0 ? 'Easier to get' : 'Harder to get'),
  material: (w) => `Cheaper ${w.through}`,
};
const expected = (w) => (w.dir < 0 ? 'Likely to fall' : 'May rise');
function whatToDo(w) {
  if (w.dir < 0) return w.done ? 'Already fell, wait to buy' : 'Sell now, wait to buy';
  return w.done ? 'Already rose' : 'Buy soon if you need it';
}

/** Items the person watches, crafts, or needs for a craft one of their characters knows. */
function myItems() {
  const spells = new Set(data.addon.characters.flatMap((c) => c.recipes));
  const mine = new Set(settings.watch);
  for (const c of data.crafts) if (spells.has(c.spell)) [c.productId, ...c.materials.map((m) => m.id)].forEach((id) => mine.add(id));
  return mine;
}

/** One line on the price screens while a patch may still be moving prices. */
function patchBanner() {
  const patch = data.warnings.find((p) => p.items.some((i) => !i.done));
  if (!patch) return [];
  const mine = myItems();
  const yours = patch.items.filter((i) => mine.has(i.id)).length;
  const count = yours || patch.items.length;
  return [el('p', { class: 'patchbanner' }, `The ${patch.date} patch may move the price of ${count} ${count === 1 ? 'item' : 'items'}${yours ? ' you craft, use or watch' : ''}. `,
    el('button', { type: 'button', onclick: () => { tab = 'patches'; render(); scrollTo(0, 0); } }, 'See which'))];
}

/** Buying today is poor advice when a patch has just made the material easier to get. */
function fallingMaterial(craft) {
  if (craft.advice !== 'buy' && craft.advice !== 'both') return null;
  const falling = new Set(data.warnings.flatMap((p) => p.items).filter((i) => i.dir < 0 && !i.done).map((i) => i.id));
  const material = craft.materials.find((m) => falling.has(m.id));
  return material && el('div', { class: 'soft' }, `${material.name} may get cheaper after the patch`);
}

function recordText() {
  const { down, up } = data.warningRecord;
  const say = ({ cases, right, patches: n }, what) => cases >= 5 && `${Math.round((right / cases) * 100)}% of expected ${what} came true (${cases} prices, ${n} ${n === 1 ? 'patch' : 'patches'})`;
  const parts = [say(down, 'falls'), say(up, 'rises')].filter(Boolean);
  return parts.length ? `In this auction house so far, compared with the rest of the market three days later: ${parts.join('; ')}.` : '';
}

function warningPanels() {
  const intro = el('p', { class: 'soft' }, `Prices usually move within a day or two of a patch, so act early. ${recordText()}`);
  if (!data.warnings.length) return [el('section', { class: 'panel' }, el('h2', {}, 'No patch is moving prices right now'), el('p', {}, 'When Blizzard posts a change that should move prices, the affected items are listed here for five days.'), intro)];
  const mine = myItems();
  const columns = [
    ['name', 'Item', (w) => [itemLink(w.id, w.name), mine.has(w.id) && el('span', { class: 'soft' }, ' (yours)')]],
    ['dir', 'Expected', expected, 'text'],
    ['kind', 'Why', (w) => el('span', { title: w.note }, KIND[w.kind](w)), 'text'],
    ['todo', 'What to do', (w) => w.todo, 'text'],
    ['before', 'Before patch', (w) => money(w.before)],
    ['price', 'Now', (w) => money(w.price)],
    ['moved', 'Change', (w) => percent(w.moved)],
    ['soldPerDay', 'Sold per day', (w) => perDay(w.soldPerDay)],
  ];
  return [intro, ...data.warnings.map((p) => {
    const holder = el('div');
    // Your own items first, then the biggest markets.
    const rows = p.items.map((w) => ({ ...w, todo: whatToDo(w), weight: (mine.has(w.id) ? 1e15 : 0) + w.before * w.soldPerDay }));
    fill(holder, 'warnings', columns, rows, '', 15);
    return el('section', { class: 'panel table' }, el('h2', { style: 'padding: 16px 18px 0' }, `What the ${p.date} patch may do to prices`), holder);
  })];
}

function patches() {
  if (!data.patches.length) return [el('h1', {}, 'Patch notes'), el('p', { class: 'empty soft' }, 'No patch notes are loaded. Press Refresh to try again.')];
  return [
    el('h1', {}, 'Patch notes that touch items'),
    ...warningPanels(),
    el('h2', { style: 'margin-top: 28px' }, 'All patches'),
    el('p', { class: 'soft' }, 'Changes compare the three days after a patch with the three days before. Other things may have moved a price at the same time.'),
    ...data.patches.map((p) => {
      const moved = p.items.filter((i) => i.change != null).slice(0, 8);
      return el('section', { class: 'panel' },
        el('h2', {}, p.date),
        el('ul', {}, p.notes.map((n) => el('li', {}, n.text))),
        moved.length > 0 && el('div', { class: 'moves' }, moved.map((i) => el('span', {}, itemLink(i.id, i.name), ` ${percent(i.change)}`))));
    }),
  ];
}

function addon() {
  const { gameDir, installed, characters } = data.addon;
  const note = el('p', { role: 'status' });
  const install = async (choose) => {
    note.textContent = 'Installing…';
    try {
      const status = await window.api.install(choose);
      if (!status) { note.textContent = ''; return; }
      data.addon = status;
      showKnownFirst();
      showProblems(status.problems);
      render();
    } catch (err) { note.textContent = `Couldn't install the addon: ${err.message}.`; }
  };
  return [
    el('h1', {}, 'In-game addon'),
    el('p', { class: 'soft' }, 'Shows the recipes your characters know in the game, with when to buy the materials and when to sell the result. It also keeps a ledger of your auction purchases and sales, a graph of your gold, and what each craft really earned.'),
    el('section', { class: 'panel' },
      el('h2', {}, installed ? 'Installed' : 'Not installed yet'),
      installed && el('p', {}, `In ${gameDir}. This app updates its prices whenever it refreshes.`),
      el('div', { class: 'filters' },
        el('button', { type: 'button', onclick: () => install(false) }, installed ? 'Install again' : 'Install addon'),
        el('button', { type: 'button', onclick: () => install(true) }, 'Choose game folder')),
      note),
    el('section', { class: 'panel' },
      el('h2', {}, 'How to use it'),
      el('ol', {}, [
        'After installing, restart the game if it is open.',
        'On each character, open every profession window once. That is how the addon learns your recipes.',
        'Type /wah in the game to see when to buy and when to sell.',
        'Type /reload to load newer prices, and to send your recipes to this app.',
        'Open the Results tab to compare what your crafts earned with what was predicted when you made them.',
      ].map((t) => el('li', {}, t)))),
    el('section', { class: 'panel' },
      el('h2', {}, 'Characters'),
      characters.length
        ? el('ul', {}, characters.map((c) => el('li', {}, `${c.name}: ${c.recipes.length} recipes`)))
        : el('p', { class: 'soft' }, 'None yet. They appear here after you open a profession window in the game and type /reload.')),
  ];
}

/** Fills `holder` with a sortable table, 100 rows at a time. */
function fill(holder, name, columns, rows, emptyText, limit = PAGE) {
  if (!rows.length) { holder.replaceChildren(el('p', { class: 'empty soft', style: 'padding-inline: 18px' }, emptyText)); return; }
  const [key, dir] = sort[name];
  const text = { advice: ADVICE, state: STATE }[key];
  const value = (r) => (text ? text[r[key]] : r[PER_DAY[key]] ?? r[key]);
  const sorted = [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x == null || y == null) return (x == null) - (y == null);
    return dir * (typeof x === 'string' ? x.localeCompare(y) : x - y);
  });
  const again = (n) => fill(holder, name, columns, rows, emptyText, n);
  holder.replaceChildren(el('table', {},
    el('thead', {}, el('tr', {}, columns.map(([k, title, , cls]) => el('th', { class: cls, scope: 'col', 'aria-sort': k === key ? (dir > 0 ? 'ascending' : 'descending') : null },
      el('button', { type: 'button', onclick: () => {
        sort[name] = [k, k === key ? -dir : typeof rows[0][k] === 'string' ? 1 : -1];
        again(limit);
        holder.querySelectorAll('th button')[columns.findIndex((c) => c[0] === k)].focus();
      } }, title, k === key ? (dir > 0 ? ' ▲' : ' ▼') : ''))))),
    el('tbody', {}, sorted.slice(0, limit).map((r) => el('tr', {}, columns.map(([, , cell, cls]) => el('td', { class: cls }, cell(r)))))),
  ), ...(sorted.length > limit ? [el('button', { class: 'more', type: 'button', onclick: () => again(limit + PAGE) }, `Show more (${(sorted.length - limit).toLocaleString()} left)`)] : []));
}

// ---------- one item ----------

function showItem(id) {
  openItem = id;
  render();
  scrollTo(0, 0);
  $('view').focus({ preventScroll: true });
}

function verdict(item) {
  const change = item.usual ? item.price / item.usual - 1 : 0;
  const against = Math.abs(change) < 0.005 ? 'The same as' : `${percent(Math.abs(change)).slice(1)} ${change > 0 ? 'above' : 'below'}`;
  const range = item.days ? `${item.days} days` : null;
  const record = data.record[item.state];
  const lines = {
    low: ['Low price: a good time to buy', `${against} its usual ${money(item.usual)} over ${range}.`],
    high: ['High price: a good time to sell', `${against} its usual ${money(item.usual)} over ${range}.`],
    normal: ['Normal price', `${against} its usual ${money(item.usual)} over ${range}.`],
    unknown: ['Not enough history to judge', 'This item needs at least five days of prices.'],
  }[item.state];
  const out = [el('p', { class: 'verdict' }, lines[0]), el('p', {}, lines[1])];
  for (const w of item.warnings) out.push(el('p', {}, el('strong', {}, `${expected(w)} after the ${w.date} patch. `), `${KIND[w.kind](w)}. ${whatToDo(w)}.`));
  if (item.settling) out.push(el('p', {}, `The ${item.patchDate} patch affected this item and prices may still be settling, so treat this with care.`));
  else if (item.patchDate && item.state !== 'unknown') out.push(el('p', { class: 'soft' }, `Only days since the ${item.patchDate} patch are counted.`));
  if (record?.cases >= 100 && item.state !== 'normal') {
    out.push(el('p', { class: 'soft' }, `In this auction house so far, prices rated ${STATE[item.state].toLowerCase()} were higher three days later ${Math.round(record.rose * 100)}% of the time.`));
  }
  return out;
}

async function renderItem(id) {
  const item = await window.api.item(id);
  if (openItem !== id) return;
  if (!item) {
    $('view').replaceChildren(el('p', { class: 'empty' }, 'This item isn’t listed in this auction house right now.'));
    return;
  }
  const watched = settings.watch.includes(id);
  const tiles = [['Price now', money(item.price)], ['Lowest listing', money(item.lowest)], ['Usual price', money(item.usual)], ['Buy at or below', money(item.buyAt)], ['Sell at or above', money(item.sellAt)], ['Listed', item.listed.toLocaleString()], ['Sold per day', perDay(item.soldPerDay)]];
  $('view').replaceChildren(
    el('div', { class: 'head' },
      el('button', { type: 'button', onclick: () => { openItem = null; render(); } }, `Back to ${TABS[tab].toLowerCase()}`),
      el('h1', {}, item.name),
      el('button', { class: 'watch', type: 'button', 'aria-pressed': String(watched), onclick: () => toggleWatch(id) }, watched ? 'Stop watching' : 'Watch')),
    el('section', { class: 'panel' }, verdict(item),
      el('dl', { class: 'tiles' }, tiles.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v))))),
    chartPanel(item),
    ...patchPanel(item), ...recipePanels(item), ...usedInPanel(item),
  );
}

function chartPanel(item) {
  const numbered = item.patches.map((p, i) => ({ day: p.day, number: i + 1 }));
  const body = el('div');
  const daily = [...item.series, item.now];
  let points = daily;
  let mode = 'daily';
  let asTable = false;
  const buttons = { daily: 'All days', hourly: 'Last 7 days', table: 'Table' };
  const bar = Object.entries(buttons).map(([key, text]) => el('button', { type: 'button', onclick: () => pick(key) }, text));
  const draw = () => {
    bar.forEach((b, i) => b.setAttribute('aria-pressed', String([mode === 'daily', mode === 'hourly', asTable][i])));
    body.replaceChildren(asTable
      ? el('div', { class: 'scroll' }, el('table', {},
        el('thead', {}, el('tr', {}, el('th', {}, 'When'), el('th', {}, 'Price'), el('th', {}, 'Listed'))),
        el('tbody', {}, [...points].reverse().map((p) => el('tr', {},
          el('td', {}, new Date(p.day * 1000).toLocaleString(undefined, mode === 'daily' ? { dateStyle: 'medium', timeZone: 'UTC' } : { dateStyle: 'medium', timeStyle: 'short' })),
          el('td', {}, money(p.price)), el('td', {}, p.listed.toLocaleString()))))))
      : priceChart(points, numbered, { hourly: mode === 'hourly' }));
  };
  async function pick(key) {
    if (key === 'table') { asTable = !asTable; draw(); return; }
    mode = key;
    if (key === 'daily') { points = daily; draw(); return; }
    try {
      const hourly = await window.api.hourly(item.id);
      if (mode === 'hourly') { points = hourly; draw(); }
    } catch (err) {
      if (mode === 'hourly') body.replaceChildren(el('p', { class: 'empty' }, `Couldn't load hourly prices (${err.message}).`));
    }
  }
  draw();
  return el('section', { class: 'panel' }, el('div', { class: 'charthead' }, el('h2', {}, 'Price per unit'), bar), body);
}

function patchPanel(item) {
  if (!item.patches.length) return [];
  return [el('section', { class: 'panel' }, el('h2', {}, 'Patches that affected this item'),
    el('ul', { class: 'patchlist' }, item.patches.map((p, i) => el('li', {},
      el('h3', {}, el('span', { class: 'badge' }, String(i + 1)), p.date,
        p.change == null ? '' : `: price ${percent(p.change)} in the three days after`),
      el('ul', {}, p.notes.slice(0, 6).map((n) => el('li', {}, n.text)))))))];
}

function recipePanels(item) {
  return item.recipes.map((c) => el('section', { class: 'panel table' },
    el('div', { style: 'padding: 16px 18px 6px' },
      el('h2', {}, `Crafting it (${data.professions[c.profession]} ${c.skill ?? ''}`.trim() + `${c.makes > 1 ? `, makes ${c.makes}` : ''})`),
      c.profit == null
        ? el('p', {}, 'At least one material has no price here, so the cost is unknown.')
        : el('p', {}, el('strong', {}, ADVICE[c.advice]), `. Materials cost ${money(c.cost)} and you receive ${money(c.revenue)}: `, signed(c.profit), ` ${c.profit >= 0 ? 'profit' : 'loss'}.`,
          c.targetProfit != null && [` Buy all materials for ${money(c.buyAt)} or less and sell at ${money(c.sellAt)} or more each to make `, signed(c.targetProfit), '.'],
          c.lostDeposits > 0 && ` This takes off ${money(c.lostDeposits)} for deposits lost on listings that don’t sell.`,
          c.cooldown && ` You can craft it once every ${hours(c.cooldown)}.`)),
    el('table', {},
      el('thead', {}, el('tr', {}, ['Material', 'Needed', 'Each', 'Total', 'Buy at or below', 'Price is'].map((t) => el('th', { scope: 'col' }, t)))),
      el('tbody', {}, c.materials.map((m) => el('tr', {},
        el('td', {}, m.name ? itemLink(m.id, m.name) : `Item ${m.id}, not listed`), el('td', {}, String(m.count)), el('td', {}, money(m.price)),
        el('td', {}, money(m.price == null ? null : m.price * m.count)), el('td', {}, money(m.buyAt)), el('td', {}, STATE[m.state])))))));
}

function usedInPanel(item) {
  if (!item.usedIn.length) return [];
  return [el('section', { class: 'panel table' }, el('h2', { style: 'padding: 16px 18px 0' }, 'Best crafts that use it'),
    el('table', {}, el('thead', {}, el('tr', {}, ['Craft', 'Profit now', 'Usual profit', 'Sold per day'].map((t) => el('th', { scope: 'col' }, t)))),
      el('tbody', {}, item.usedIn.map((c) => el('tr', {}, el('td', {}, itemLink(c.productId, c.name)), el('td', {}, signed(c.profit)), el('td', {}, signed(c.usualProfit)), el('td', {}, perDay(c.soldPerDay)))))))];
}

async function toggleWatch(id) {
  const has = settings.watch.includes(id);
  settings = await window.api.settings({ watch: has ? settings.watch.filter((w) => w !== id) : [...settings.watch, id] });
  data.watch = await window.api.watch();
  data.alerts = await window.api.alerts();
  render();
}

// ---------- search and controls ----------

function search() {
  const text = $('search').value.trim().toLowerCase();
  const list = $('results');
  if (text.length < 2 || !data) { list.hidden = true; return; }
  const found = data.names.filter(([, name]) => name.toLowerCase().includes(text))
    .sort((a, b) => b[1].toLowerCase().startsWith(text) - a[1].toLowerCase().startsWith(text) || b[2] - a[2]).slice(0, 10);
  list.replaceChildren(...(found.length
    ? found.map(([id, name]) => el('li', {}, el('button', { type: 'button', onclick: () => { $('search').value = ''; list.hidden = true; showItem(id); } }, name)))
    : [el('li', { class: 'soft' }, 'No item with that name is listed.')]));
  list.hidden = false;
}
$('search').addEventListener('input', search);
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('results').querySelector('button')?.click();
  if (e.key === 'Escape') $('results').hidden = true;
});
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) $('results').hidden = true; });
$('refresh').addEventListener('click', () => load(true));

for (const key of ['region', 'set', 'faction']) {
  $(key).addEventListener('change', async (e) => {
    settings = await window.api.settings({ [key]: e.target.value });
    // Never leave one house's prices on screen under another house's name.
    data = null;
    load();
  });
}

const { settings: saved, rulesets, hasTray, open } = await window.api.start();
settings = saved;
$('set').append(...Object.entries(rulesets).map(([key, name]) => el('option', { value: key }, name)));
for (const key of ['region', 'set', 'faction']) $(key).value = settings[key];
const openFromAlert = (item) => {
  if (item != null && item !== 'patches') { showItem(item); return; }
  tab = item ?? 'alerts';
  openItem = null;
  render();
};
if (open) { tab = open.item === 'patches' ? 'patches' : 'alerts'; openItem = open.item === 'patches' ? null : open.item; }
await render();
await load();
setInterval(showAge, 60_000);
window.api.onUpdated(() => load());
window.api.onOpen(openFromAlert);
// Coming back from the game is when new recipes may have been saved.
window.addEventListener('focus', async () => {
  if (!data) return;
  const before = JSON.stringify(data.addon.characters);
  data.addon = await window.api.addon();
  if (JSON.stringify(data.addon.characters) === before || openItem != null) return;
  showKnownFirst();
  render();
});

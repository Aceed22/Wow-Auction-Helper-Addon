import { el, percent } from './dom.js';
import { priceChart } from './chart.js';
import { formatMoney as money } from '../core/money.js';

const $ = (id) => document.getElementById(id);
const TABS = { crafts: 'Crafts', materials: 'Materials', watch: 'Watchlist', patches: 'Patch notes' };
const ADVICE = {
  both: 'Buy, craft and sell now', buy: 'Buy materials now', sell: 'Sell now', wait: 'Wait to sell',
  none: 'No strong signal', loss: 'Not profitable', unknown: 'Missing a price',
};
const STATE = { low: 'Low', normal: 'Normal', high: 'High', unknown: 'Too little history' };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HOUR = 3600_000;
const PAGE = 100;

let settings;
let data = null;
let tab = 'crafts';
let openItem = null;
let loadCount = 0;
const filter = { profession: '', minSold: 5, profitable: true, text: '', state: '' };
const sort = { crafts: ['profit', -1], materials: ['soldPerDay', -1], watch: ['name', 1] };

const signed = (v) => el('span', { class: v > 0 ? 'up' : v < 0 ? 'down' : null }, money(v));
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
  $('view').replaceChildren(...{ crafts, materials, watch, patches }[tab]());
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
    ['name', 'Craft', (c) => itemLink(c.productId, c.name)],
    ['advice', 'What to do', (c) => ADVICE[c.advice], 'text'],
    ['cost', 'Materials now', (c) => money(c.cost)],
    ['revenue', 'You receive', (c) => money(c.revenue)],
    ['profit', 'Profit now', (c) => signed(c.profit)],
    ['usualProfit', 'Usual profit', (c) => signed(c.usualProfit)],
    ['soldPerDay', 'Sold per day', (c) => perDay(c.soldPerDay)],
  ];
  const update = () => fill(holder, 'crafts', columns, data.crafts.filter((c) => (c.soldPerDay ?? 0) >= filter.minSold
    && (!filter.profession || c.profession === filter.profession) && (!filter.profitable || c.profit > 0)),
  'No crafts match. Try lowering the sales figure or including crafts that lose money.');
  update();
  return [
    el('h1', {}, 'What to craft'),
    el('p', { class: 'soft' }, `Profit for one craft after the ${Math.round(data.cut * 100)}% auction house cut. Deposits and crafting cooldowns aren’t included.`),
    el('div', { class: 'filters' },
      el('select', { 'aria-label': 'Profession', onchange: (e) => { filter.profession = e.target.value; update(); } },
        el('option', { value: '' }, 'All professions'), names.map(([key, name]) => el('option', { value: key, selected: key === filter.profession }, name))),
      minSold(update), check('Profitable only', 'profitable', update)),
    holder,
  ];
}

const priceColumns = [
  ['name', 'Item', (i) => itemLink(i.id, i.name)],
  ['state', 'Price is', (i) => STATE[i.state], 'text'],
  ['price', 'Now', (i) => money(i.price)],
  ['usual', 'Usual', (i) => money(i.usual)],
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

function patches() {
  if (!data.patches.length) return [el('h1', {}, 'Patch notes'), el('p', { class: 'empty soft' }, 'No patch notes are loaded. Press Refresh to try again.')];
  return [
    el('h1', {}, 'Patch notes that touch items'),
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

/** Fills `holder` with a sortable table, 100 rows at a time. */
function fill(holder, name, columns, rows, emptyText, limit = PAGE) {
  if (!rows.length) { holder.replaceChildren(el('p', { class: 'empty soft', style: 'padding-inline: 18px' }, emptyText)); return; }
  const [key, dir] = sort[name];
  const text = { advice: ADVICE, state: STATE }[key];
  const value = (r) => (text ? text[r[key]] : r[key]);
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
  const tiles = [['Price now', money(item.price)], ['Lowest listing', money(item.lowest)], ['Usual price', money(item.usual)], ['Listed', item.listed.toLocaleString()], ['Sold per day', perDay(item.soldPerDay)]];
  $('view').replaceChildren(
    el('div', { class: 'head' },
      el('button', { type: 'button', onclick: () => { openItem = null; render(); } }, `Back to ${TABS[tab].toLowerCase()}`),
      el('h1', {}, item.name),
      el('button', { class: 'watch', type: 'button', 'aria-pressed': String(watched), onclick: () => toggleWatch(id) }, watched ? 'Stop watching' : 'Watch')),
    el('section', { class: 'panel' }, verdict(item),
      el('dl', { class: 'tiles' }, tiles.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v))))),
    chartPanel(item),
    ...weekdayPanel(item), ...patchPanel(item), ...recipePanels(item), ...usedInPanel(item),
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

function weekdayPanel(item) {
  if (!item.weekdays) return [];
  const order = item.weekdays.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const [[low, lowDay], [high, highDay]] = [order[0], order.at(-1)];
  const text = high - low < 0.05
    ? 'Prices are about the same on every day of the week.'
    : `Usually cheapest on ${DAYS[lowDay]} (${percent(low)} against the days around it) and dearest on ${DAYS[highDay]} (${percent(high)}).`;
  return [el('section', { class: 'panel' }, el('h2', {}, 'Day of the week'), el('p', {}, text),
    el('p', { class: 'soft' }, 'Based on a few weeks of prices, with days counted in UTC, so expect exceptions.'))];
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
        : el('p', {}, el('strong', {}, ADVICE[c.advice]), `. Materials cost ${money(c.cost)} and you receive ${money(c.revenue)}: `, signed(c.profit), ` ${c.profit >= 0 ? 'profit' : 'loss'}, against a usual `, signed(c.usualProfit), '.')),
    el('table', {},
      el('thead', {}, el('tr', {}, ['Material', 'Needed', 'Each', 'Total', 'Usual each', 'Price is'].map((t) => el('th', { scope: 'col' }, t)))),
      el('tbody', {}, c.materials.map((m) => el('tr', {},
        el('td', {}, m.name ? itemLink(m.id, m.name) : `Item ${m.id}, not listed`), el('td', {}, String(m.count)), el('td', {}, money(m.price)),
        el('td', {}, money(m.price == null ? null : m.price * m.count)), el('td', {}, money(m.usual)), el('td', {}, STATE[m.state])))))));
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

const { settings: saved, rulesets } = await window.api.start();
settings = saved;
$('set').append(...Object.entries(rulesets).map(([key, name]) => el('option', { value: key }, name)));
for (const key of ['region', 'set', 'faction']) $(key).value = settings[key];
await render();
await load();
setInterval(showAge, 60_000);
setInterval(() => load(), HOUR);

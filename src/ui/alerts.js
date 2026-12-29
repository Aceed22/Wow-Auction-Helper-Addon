import { el } from './dom.js';
import { formatMoney as money } from '../core/money.js';

/** The Alerts screen: what is at its target now, and what to be told about. */
export function alertsScreen({ list, rules, hasTray, knowsRecipes, itemLink, change }) {
  const note = el('span', { role: 'status', class: 'soft' });
  const attempt = async (fn) => { try { await fn(); } catch (err) { note.textContent = `That didn't work (${err.message}).`; } };
  const check = (key, label) => el('label', {},
    el('input', { type: 'checkbox', checked: rules[key], disabled: key !== 'on' && !rules.on, onchange: (e) => attempt(() => change({ [key]: e.target.checked })) }), label);
  const test = () => attempt(async () => {
    note.textContent = await window.api.testAlert()
      ? 'Sent. If nothing appeared, look at your computer’s notification settings.'
      : 'This computer doesn’t support notifications.';
  });

  return [
    el('h1', {}, 'Price alerts'),
    el('p', { class: 'soft' }, 'A notification tells you when a material drops to its buy price or a craft reaches its sell price. Each price is announced once, until it moves away and comes back.'),
    el('section', { class: 'panel options' },
      check('on', 'Send price alerts'),
      check('watch', 'For items on my watchlist'),
      check('crafts', 'For recipes my characters know, and their main materials'),
      el('label', {}, 'Only recipes that make at least',
        el('input', { type: 'number', min: 0, step: 1, value: rules.minProfit / 10000, disabled: !rules.on || !rules.crafts,
          onchange: (e) => attempt(() => change({ minProfit: Math.max(0, Math.round((Number(e.target.value) || 0) * 10000)) })) }), 'gold at their targets'),
      hasTray && check('background', 'Keep checking after I close the window'),
      rules.on && rules.crafts && !knowsRecipes && el('p', { class: 'soft' }, 'No recipes are known yet. Set up the in-game addon to get alerts for them.'),
      el('div', {}, el('button', { type: 'button', onclick: test }, 'Send a test alert'), ' ', note),
      el('p', { class: 'soft' }, 'Windows may hold notifications back while a game fills the screen. You’ll find them in the notification center afterwards.')),
    rules.on && el('section', { class: 'panel table' },
      el('h2', { style: 'padding: 16px 18px 0' }, 'At target now'),
      list.length
        ? el('table', {},
          el('thead', {}, el('tr', {}, ['Item', 'What to do', 'Now', 'Target', 'Usual', 'Since'].map((t, i) => el('th', { scope: 'col', class: i === 1 ? 'text' : null }, t)))),
          el('tbody', {}, list.map((a) => el('tr', {},
            el('td', {}, itemLink(a.id, a.name)),
            el('td', { class: 'text' }, a.side === 'buy' ? 'Buy' : 'Sell'),
            el('td', {}, money(a.price)),
            el('td', {}, `${money(a.target)} or ${a.side === 'buy' ? 'less' : 'more'}`),
            el('td', {}, money(a.usual)),
            el('td', {}, a.since == null ? '–' : new Date(a.since * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))))))
        : el('p', { class: 'empty soft', style: 'padding-inline: 18px' }, 'Nothing you follow is at its target right now.')),
  ].filter(Boolean);
}

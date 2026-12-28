import { el, svg } from './dom.js';
import { formatMoney } from '../core/money.js';

const H = 270;
const PAD = { top: 26, right: 78, bottom: 26, left: 66 };

function ticks(min, max, count = 4) {
  const rough = (max - min || max || 1) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough));
  const out = [];
  for (let v = Math.floor(min / step) * step; ; v += step) {
    out.push(v);
    if (v >= max) return out;
  }
}

/**
 * Price line with numbered patch markers.
 * points: [{ day, price, listed }] with `day` in unix seconds.
 * patches: [{ day, number }]
 */
export function priceChart(points, patches, { hourly = false } = {}) {
  const box = el('div', { class: 'chart' });
  if (points.length < 2) {
    box.append(el('p', { class: 'soft empty' }, 'There isn’t enough price history to draw yet.'));
    return box;
  }
  const short = (t) => new Date(t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: hourly ? undefined : 'UTC' });
  const label = (t) => (hourly
    ? new Date(t * 1000).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' })
    : short(t));

  function draw() {
    const width = box.clientWidth;
    if (!width) return;
    box.replaceChildren();
    const prices = points.map((p) => p.price);
    const marks = ticks(Math.min(...prices), Math.max(...prices));
    const [lo, hi] = [marks[0], marks.at(-1)];
    const [t0, t1] = [points[0].day, points.at(-1).day];
    const x = (t) => PAD.left + ((t - t0) / (t1 - t0)) * (width - PAD.left - PAD.right);
    const y = (p) => H - PAD.bottom - ((p - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
    const last = points.at(-1);
    const root = svg('svg', { viewBox: `0 0 ${width} ${H}`, role: 'img', tabindex: 0, 'aria-label': `Price from ${label(t0)} to ${label(t1)}, now ${formatMoney(last.price)}. Use the arrow keys to read each point.` });

    for (const m of marks) {
      root.append(svg('line', { class: 'grid', x1: PAD.left, x2: width - PAD.right, y1: y(m), y2: y(m) }));
      root.append(svg('text', { x: PAD.left - 8, y: y(m) + 4, 'text-anchor': 'end' }, formatMoney(m)));
    }
    const steps = Math.min(points.length - 1, Math.max(2, Math.floor(width / 150)));
    for (let i = 0; i <= steps; i++) {
      const t = points[Math.round((i / steps) * (points.length - 1))].day;
      root.append(svg('text', { x: x(t), y: H - 7, 'text-anchor': 'middle' }, short(t)));
    }
    for (const p of patches) {
      if (p.day < t0 || p.day > t1) continue;
      root.append(svg('line', { class: 'patch', x1: x(p.day), x2: x(p.day), y1: 20, y2: H - PAD.bottom }));
      root.append(svg('circle', { class: 'flag', cx: x(p.day), cy: 11, r: 10 }));
      root.append(svg('text', { class: 'num', x: x(p.day), y: 15 }, p.number));
    }
    // A day nobody listed the item breaks the line instead of being bridged.
    const gap = hourly ? 3600 * 2.5 : 86400 * 1.5;
    const d = points.map((p, i) => `${i && p.day - points[i - 1].day <= gap ? 'L' : 'M'}${x(p.day).toFixed(1)},${y(p.price).toFixed(1)}`).join('');
    root.append(svg('path', { class: 'price', d }));
    root.append(svg('circle', { class: 'dot', cx: x(last.day), cy: y(last.price), r: 5 }));
    root.append(svg('text', { x: x(last.day) + 11, y: y(last.price) + 4 }, formatMoney(last.price)));

    const cross = svg('line', { class: 'cross', y1: PAD.top, y2: H - PAD.bottom, visibility: 'hidden' });
    const dot = svg('circle', { class: 'dot', r: 5, visibility: 'hidden' });
    root.append(cross, dot);
    const tip = el('div', { class: 'tip', hidden: true });
    let at = points.length - 1;
    const show = (i) => {
      at = Math.max(0, Math.min(points.length - 1, i));
      const p = points[at];
      for (const [k, v] of Object.entries({ x1: x(p.day), x2: x(p.day), visibility: 'visible' })) cross.setAttribute(k, v);
      for (const [k, v] of Object.entries({ cx: x(p.day), cy: y(p.price), visibility: 'visible' })) dot.setAttribute(k, v);
      tip.replaceChildren(el('strong', {}, formatMoney(p.price)), `${label(p.day)}, ${p.listed.toLocaleString()} listed`);
      tip.hidden = false;
      const left = x(p.day) + 14;
      tip.style.left = `${left + tip.offsetWidth > width ? x(p.day) - tip.offsetWidth - 14 : left}px`;
    };
    const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
    root.addEventListener('pointermove', (e) => {
      const t = t0 + ((e.offsetX - PAD.left) / (width - PAD.left - PAD.right)) * (t1 - t0);
      let best = 0;
      points.forEach((p, i) => { if (Math.abs(p.day - t) < Math.abs(points[best].day - t)) best = i; });
      show(best);
    });
    root.addEventListener('pointerleave', hide);
    root.addEventListener('blur', hide);
    root.addEventListener('focus', () => show(at));
    root.addEventListener('keydown', (e) => {
      const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (move) { e.preventDefault(); show(at + move); }
    });
    box.append(root, tip);
  }
  let drawn = 0;
  new ResizeObserver(() => { if (box.clientWidth !== drawn) { drawn = box.clientWidth; draw(); } }).observe(box);
  return box;
}

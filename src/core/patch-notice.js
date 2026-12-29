/**
 * Patches not announced before, leaving out those whose prices have all moved
 * already. The key counts the lines behind the warnings, because Blizzard adds
 * to a day's notes after first posting them.
 */
export function newPatches(warnings, seen) {
  const announced = new Map();
  for (const key of seen) {
    const [date, lines] = key.split('#');
    announced.set(date, Math.max(announced.get(date) ?? 0, Number(lines)));
  }
  return warnings
    .filter((p) => p.items.some((i) => !i.done) && p.lines > (announced.get(p.date) ?? 0))
    .map((p) => ({ ...p, key: `${p.date}#${p.lines}` }));
}

export function noticeText({ date, items }) {
  const names = (dir) => {
    const list = items.filter((i) => i.dir === dir).map((i) => i.name);
    return list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', ');
  };
  const [down, up] = [names(-1), names(1)];
  return {
    title: `The ${date} patch may move ${items.length === 1 ? '1 price' : `${items.length} prices`}`,
    body: [down && `Likely to fall: ${down}.`, up && `May rise: ${up}.`].filter(Boolean).join(' '),
  };
}

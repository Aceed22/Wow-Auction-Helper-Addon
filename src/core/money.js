// Prices everywhere in the app are whole copper: 100c = 1s, 100s = 1g.
export function formatMoney(copper) {
  if (copper == null || !Number.isFinite(copper)) return '–';
  const sign = copper < 0 ? '−' : '';
  const c = Math.round(Math.abs(copper));
  const gold = Math.floor(c / 10000);
  const silver = Math.floor(c / 100) % 100;
  if (gold >= 1000) return `${sign}${gold.toLocaleString('en-US')}g`;
  if (gold > 0) return `${sign}${gold}g ${String(silver).padStart(2, '0')}s`;
  if (silver > 0) return `${sign}${silver}s ${String(c % 100).padStart(2, '0')}c`;
  return `${sign}${c}c`;
}

export const DAY = 86400;

export function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The value a fraction `f` of the way through the sorted list. */
export function quantile(values, f) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const at = f * (s.length - 1);
  const i = Math.floor(at);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (at - i);
}

export function mean(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** Unix seconds of 00:00 UTC on the day containing `ts`. */
export const startOfDay = (ts) => ts - (ts % DAY);

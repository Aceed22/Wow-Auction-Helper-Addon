// The small part of Lua that addon data files use: tables of strings, numbers and booleans.

/** Writes a value as a Lua literal. Null and undefined entries are left out of tables. */
export function toLua(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Lua data must be a finite number');
    return String(value);
  }
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'string') return quote(value);
  if (Array.isArray(value)) return `{${value.map(toLua).join(',')}}`;
  if (value instanceof Map) return `{${[...value].map(([k, v]) => `[${toLua(k)}]=${toLua(v)}`).join(',')}}`;
  return `{${Object.entries(value).filter(([, v]) => v != null).map(([k, v]) => `[${quote(k)}]=${toLua(v)}`).join(',')}}`;
}

// Decimal escapes keep every control character, quote and backslash inside the string.
const quote = (s) => `"${s.replace(/[\u0000-\u001f"\\\u007f]/g, (c) => `\\${String(c.charCodeAt(0)).padStart(3, '0')}`)}"`;

/** Reads a SavedVariables file into { variableName: value }. Throws if it is anything but data. */
export function parseSavedVariables(text) {
  const token = /\s*(?:--[^\n]*\n\s*)*("(?:[^"\\]|\\[\s\S])*"|-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|[{}[\]=,;]|$)/y;
  let current;
  const next = () => {
    const at = token.lastIndex;
    const m = token.exec(text);
    if (!m) throw new Error(`unexpected text at position ${at}`);
    current = m[1];
  };
  const take = (expected) => {
    if (current !== expected) throw new Error(`expected ${expected} but found ${current || 'the end of the file'}`);
    next();
  };
  const value = () => {
    const t = current;
    if (t === '{') return table();
    next();
    if (t.startsWith('"')) return unquote(t);
    if (t === 'true') return true;
    if (t === 'false') return false;
    if (t === 'nil') return null;
    if (t !== '' && !Number.isNaN(Number(t))) return Number(t);
    throw new Error(`unexpected ${t || 'end of the file'}`);
  };
  const table = () => {
    take('{');
    const out = new Map();
    let index = 1;
    while (current !== '}') {
      if (current === '[') {
        next();
        const key = value();
        take(']');
        take('=');
        out.set(key, value());
      } else out.set(index++, value());
      if (current === ',' || current === ';') next();
      else if (current !== '}') throw new Error(`unexpected ${current || 'end of the file'}`);
    }
    next();
    return out;
  };

  const vars = {};
  next();
  while (current !== '') {
    const name = current;
    if (!/^[A-Za-z_]\w*$/.test(name)) throw new Error(`unexpected ${name}`);
    next();
    take('=');
    vars[name] = value();
  }
  return vars;
}

const ESCAPES = { n: '\n', r: '\r', t: '\t' };
const unquote = (s) => s.slice(1, -1).replace(/\\(\d{1,3}|[\s\S])/g, (_, c) => (/^\d/.test(c) ? String.fromCharCode(Number(c)) : ESCAPES[c] ?? c));

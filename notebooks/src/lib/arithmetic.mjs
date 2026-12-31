// Checks the arithmetic in worked lines such as
//   \delta_t = R_{t+1} + \gamma V(S_{t+1}) - V(S_t) = 2 + 0.9(3) - 6 = -1.3
// by putting each symbol's example value in its place and comparing every part.

export function numeric(value) {
  const s = String(value ?? '').trim().replace(/−/g, '-').replace(/^\$|\$$/g, '');
  return /^-?\d*\.?\d+$/.test(s) ? Number(s) : null;
}

/** The symbols with the values they have in one situation. */
export const withValues = (symbols, values = {}) => symbols.map((s) => ({ ...s, value: values[s.id] }));

function substitute(tex, symbols) {
  const all = symbols
    .flatMap((s) => [s.tex, ...(s.also ?? [])].map((t) => [String(t).replace(/\s/g, ''), numeric(s.value)]))
    .filter(([, v]) => v !== null)
    .sort((a, b) => b[0].length - a[0].length);
  let out = tex.replace(/\s+/g, ' ').replace(/(\\[a-zA-Z]+) (?=[a-zA-Z])/g, '$1\u0000').replace(/ /g, '');
  for (const [t, v] of all) out = out.split(t).join(`(${v})`);
  return out.replace(/\u0000/g, '');
}

export function evaluate(tex) {
  const s = tex
    .replace(/\\(left|right|,|;|!|quad|bigl|bigr|big)(?![a-zA-Z])/g, '')
    .replace(/\\(cdot|times)/g, '*').replace(/−/g, '-').replace(/\s+/g, '');
  let i = 0;
  const fail = () => { throw new Error('not arithmetic'); };
  const primary = () => {
    if (s.startsWith('\\frac', i)) {
      i += 5;
      const a = group('{', '}'); const b = group('{', '}');
      return a / b;
    }
    if (s[i] === '(') return group('(', ')');
    if (s[i] === '[') return group('[', ']');
    if (s[i] === '{') return group('{', '}');
    const m = /^\d*\.?\d+/.exec(s.slice(i));
    if (!m) fail();
    i += m[0].length;
    return Number(m[0]);
  };
  const group = (open, close) => {
    if (s[i] !== open) fail();
    i++;
    const v = sum();
    if (s[i] !== close) fail();
    i++;
    return v;
  };
  const power = () => {
    const base = primary();
    if (s[i] === '^') { i++; return base ** (s[i] === '{' ? group('{', '}') : primary()); }
    return base;
  };
  const product = () => {
    let v = power();
    for (;;) {
      if (s[i] === '*') { i++; v *= s[i] === '-' ? (i++, -power()) : power(); }
      else if (s[i] === '/') { i++; v /= power(); }
      else if (i < s.length && /[\d.({[\\]/.test(s[i])) v *= power();
      else return v;
    }
  };
  const sum = () => {
    let sign = 1;
    if (s[i] === '-') { sign = -1; i++; } else if (s[i] === '+') i++;
    let v = sign * product();
    while (s[i] === '+' || s[i] === '-') { const op = s[i++]; const p = product(); v += op === '+' ? p : -p; }
    return v;
  };
  const v = sum();
  if (i !== s.length) fail();
  return v;
}

/** { status: 'ok' | 'wrong' | 'unchecked', parts: [{ tex, value }] } */
export function checkLine(tex, symbols = []) {
  // The left side of an update arrow is the new value, so it is not compared.
  const right = String(tex).split(/\\leftarrow|\\gets/).pop();
  const updated = right !== String(tex);
  const parts = [];
  for (const piece of right.split(/=|\\doteq/)) {
    try { parts.push({ tex: piece.trim(), value: evaluate(substitute(piece, symbols)) }); } catch { /* words or an unknown symbol */ }
  }
  if (parts.length < 2) return { status: 'unchecked', parts, updated };
  const ok = parts.every((p) => Math.abs(p.value - parts[0].value) < 1e-9);
  return { status: ok ? 'ok' : 'wrong', parts, updated };
}

export const describe = (r) => r.parts.map((p) => `${p.tex} is ${Number(p.value.toFixed(6))}`).join('; ');

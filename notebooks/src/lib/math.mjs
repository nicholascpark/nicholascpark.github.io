// KaTeX rendering. \htmlData is the only trusted command, and everything rendered
// here comes from the local content/ folder.
import katex from 'katex';
import { fromHtml } from 'hast-util-from-html';
import { toHtml } from 'hast-util-to-html';

const tokenize = (tex) => tex.match(/\\[a-zA-Z]+|\\[\s\S]|\s+|[\s\S]/g) ?? [];
const isSpace = (t) => /^\s+$/.test(t);

function compile(symbols) {
  return symbols
    .flatMap((s) => [s.tex, ...(s.also ?? [])].map((tex) => ({
      id: s.id,
      tokens: tokenize(String(tex)).filter((t) => !isSpace(t)),
    })))
    .filter((s) => s.tokens.length)
    .sort((a, b) => b.tokens.length - a.tokens.length);
}

function matchAt(tokens, start, symbol) {
  let i = start;
  for (const want of symbol.tokens) {
    while (i < tokens.length && isSpace(tokens[i])) i++;
    if (tokens[i] !== want) return -1;
    i++;
  }
  return i;
}

const TEXT = new Set(['\\text', '\\textit', '\\textbf', '\\mathrm', '\\operatorname', '\\begin', '\\end', '\\tag']);

/**
 * Wrap every known symbol in \htmlData{sym=id}{...}, longest match first.
 * Symbols inside a symbol (S_t inside V(S_t)) are wrapped too, except at its first
 * character, so pointing at the V in V(S_t) still means V(S_t).
 */
export function annotate(tex, symbols = [], leftovers) {
  const compiled = compile(symbols);
  const walk = (tokens, guardFirst) => {
    let out = '';
    for (let i = 0; i < tokens.length;) {
      const t = tokens[i];
      if ((TEXT.has(t) || (guardFirst && t.startsWith('\\math'))) && tokens[i + 1] === '{') {
        let depth = 0;
        do {
          if (tokens[i] === '{') depth++;
          if (tokens[i] === '}') depth--;
          out += tokens[i++];
        } while (i < tokens.length && !(depth === 0 && tokens[i - 1] === '}'));
        continue;
      }
      let hit = null;
      if (!isSpace(t) && !(guardFirst && i === 0)) {
        for (const s of compiled) {
          const end = matchAt(tokens, i, s);
          if (end > 0 && tokens[end] !== '_') { hit = { s, end }; break; }
        }
      }
      if (hit) {
        const inner = walk(tokens.slice(i, hit.end), true);
        const wrapped = `\\htmlData{sym=${hit.s.id}}{${inner}}`;
        out += /[_^]\s*$/.test(out) ? `{${wrapped}}` : wrapped;
        i = hit.end;
      } else {
        if (leftovers && !(guardFirst && i === 0) && /^([a-zA-Z]|\\(alpha|beta|gamma|delta|epsilon|varepsilon|lambda|mu|pi|rho|sigma|theta|tau|phi|psi|omega|eta|nu|xi|zeta|kappa|chi))$/.test(t)) leftovers.push(t);
        out += t;
        i++;
      }
    }
    return out;
  };
  return walk(tokenize(tex), false);
}

/** Put every "=" after the first on its own line. */
export function stack(tex) {
  const [first, ...rest] = String(tex).split(/(?<![\\a-zA-Z{])=/);
  if (rest.length < 2 && !/\\leftarrow/.test(first)) return tex;
  const arrow = first.includes('\\leftarrow');
  const head = arrow ? first.replace('\\leftarrow', '&\\leftarrow') : `${first}&=${rest.shift()}`;
  return `\\begin{aligned}${[head, ...rest.map((r) => `&=${r}`)].join('\\\\')}\\end{aligned}`;
}

/** KaTeX puts the space after a symbol inside its span. Move it out, so a highlight covers only the symbol. */
function tightenSymbols(html) {
  const tree = fromHtml(html, { fragment: true });
  const isSpaceSpan = (n) => n?.type === 'element' && [n.properties.className].flat().includes('mspace');
  const walk = (node) => {
    for (let i = 0; i < (node.children?.length ?? 0); i++) {
      const child = node.children[i];
      walk(child);
      if (child.properties?.dataSym && isSpaceSpan(child.children.at(-1))) node.children.splice(i + 1, 0, child.children.pop());
    }
  };
  walk(tree);
  return toHtml(tree);
}

/** Remembers results, so that a page redraws quickly after an edit. */
export function remember(fn) {
  const known = new Map();
  return (text, symbols = [], ...rest) => {
    const key = JSON.stringify([text, symbols.map((s) => [s.id, s.tex, s.also]), rest]);
    if (!known.has(key)) {
      if (known.size > 5000) known.clear();
      known.set(key, fn(text, symbols, ...rest));
    }
    return known.get(key);
  };
}

export const renderMath = (tex, { symbols = [], display = false, strict = false } = {}) => draw(String(tex), symbols, display, strict);

const draw = remember((tex, symbols, display, strict) => {
  const html = katex.renderToString(annotate(tex, symbols), {
    displayMode: display,
    throwOnError: strict,
    errorColor: 'currentColor',
    trust: (ctx) => ctx.command === '\\htmlData',
    strict: (code) => (code === 'htmlExtension' ? 'ignore' : 'warn'),
  });
  return html.includes('data-sym') ? tightenSymbols(html) : html;
});

/** Throws with a readable message when the formula cannot be drawn. */
export function assertMath(tex) {
  try {
    renderMath(tex, { strict: true });
  } catch (e) {
    throw new Error(`KaTeX cannot read this formula. ${e.message.replace(/^KaTeX parse error:\s*/, '')}`);
  }
}

/** The ids of the symbols used in some formulas, in order of first use. */
export function symbolsIn(formulas, symbols) {
  const found = [];
  for (const tex of formulas) for (const [, id] of annotate(String(tex), symbols).matchAll(/\\htmlData\{sym=([^}]+)\}/g)) if (!found.includes(id)) found.push(id);
  return found;
}

/** The main formula: every symbol can be reached with the keyboard. */
export function focusable(html, symbols) {
  const names = Object.fromEntries(symbols.map((s) => [s.id, String(s.name || s.tex)]));
  return html
    .replace(/<span class="katex-mathml">[\s\S]*?<\/math><\/span>/, '')
    .replace('class="katex-html" aria-hidden="true"', 'class="katex-html"')
    .replace(/data-sym="([^"]+)"/g, (m, id) =>
      `${m} tabindex="0" role="button" aria-label="${(names[id] ?? id).replace(/[$"<>&]/g, '')}"`);
}

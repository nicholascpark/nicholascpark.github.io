// The map, and one page per concept or equation.
import { site, formatDate } from '../lib/content.mjs';
import { texts, symbols as allSymbols, map, relations, life, thoughts, MAP, SYMBOLS, TEXTS, THOUGHTS, conceptFile } from './content.mjs';
import { graph, layout, edges, route, ancestors } from './graph.mjs';
import { renderMath, focusable, symbolsIn, stack } from '../lib/math.mjs';
import { renderText, renderExact, renderBody } from './markdown.mjs';
import { checkLine, describe, numeric, withValues } from '../lib/arithmetic.mjs';
import { escapeHtml as esc } from '../entries/markdown.mjs';

const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false).map(([k, v]) => ` ${k}="${esc(v === true ? '' : v)}"`).join('');
const cls = (...names) => { const c = names.flat().filter(Boolean).join(' '); return c ? ` class="${c}"` : ''; };
const each = (list, fn) => (list ?? []).map(fn).join('');

/** Everything the parts of a page need: what is edited, the graph, the symbols. */
function tools({ base, edit, mine }) {
  // A concept I am still working out is only for me.
  const g = graph(map().filter((m) => edit || mine || !m.private));
  const symbols = allSymbols();
  const t = texts();
  const c = site().controls;

  /** A piece of text that can be edited on the page. kind: text, md (emphasis, links, $math$), exact (someone's words), math, date */
  const E = ({ file, path, kind = 'text', value, symbols: known = [], as = 'span', display = false, stacked = false, cls: name, item, by, empty }) => {
    const raw = value ?? '';
    const html = raw === '' ? ''
      : kind === 'math' ? renderMath(stacked ? stack(raw) : raw, { symbols: known, display })
      : kind === 'md' ? renderText(typeof raw === 'number' ? String(raw).replace(/^-/, '−') : raw, known)
      : kind === 'date' ? formatDate(raw)
      : renderExact(raw);
    return `<${as}${cls(name)}${edit ? attrs({ 'data-file': file, 'data-path': path, 'data-kind': kind, 'data-item': item, 'data-by': by, 'data-empty': empty ?? c.empty }) : ''}>${html}</${as}>`;
  };
  /** A fixed text, from site.yaml. */
  const T = (k, { as, cls: name } = {}) => E({ file: TEXTS, path: k, value: k.split('.').reduce((o, p) => o?.[p], t), as, cls: name });
  /** "+ ..." in edit mode. */
  const Add = ({ file, list, step, label }) => (edit ? `<button type="button" class="add"${attrs({ 'data-add': list, 'data-file': file, 'data-step': step })}>${esc(label)}</button>` : '');
  /** A label with fixed answers: whose words (voices), or invented / from my life (origins). */
  const Choice = ({ file, path, value, set = 'voices' }) => `<span${edit ? attrs({ 'data-file': file, 'data-path': path, 'data-kind': 'choice', 'data-set': set, 'data-value': value }) : ''}>${esc(t[set][value] ?? value)}</span>`;
  /** Whose words these are, in writing. */
  const By = ({ by, byPath, cite, file, date, path, citePath }) => `<p class="label">${Choice({ file, path: byPath, value: by })}${cite ? `, ${citePath ? E({ file, path: citePath, value: cite }) : esc(cite)}` : ''}${date ? `, ${E({ file, path, kind: 'date', value: date })}` : ''}</p>`;
  /** A concept as a link: its name, and its result when it has a derivation. */
  const Node = (node, { editable = false } = {}) => `<a${cls('node', node.written ? 'written' : 'unwritten', node.private && 'private')} href="${base}/${node.id}/" data-id="${node.id}"><span class="name">${
    editable ? E({ file: MAP, path: `${node.index}.name`, value: node.name, item: `${node.index}` }) : esc(node.name)}${
    node.questions?.length ? `<span class="asked"${attrs({ title: t.concept.questions })}>&thinsp;?</span>` : ''}</span>${
    node.written ? `<span class="result">${renderMath(node.result.tex)}</span>` : `<span class="visually-hidden">, ${esc(c.notWritten)}</span>`}</a>`;
  /** A result of another concept, cited in a reason. Pointing at it shows the formula. */
  const Ref = ({ to, text }) => {
    const [id, at] = to.split('#');
    const node = g.by[id];
    const step = node?.steps.find((s) => s.id === at) ?? (at ? undefined : node?.result);
    const label = text ?? (node ? (step && step !== node.result ? `${node.name}, step\u00a0${step.n}` : node.name) : to);
    return `<a class="ref" href="${base}/${id}/${step ? `#${step.id}` : ''}">${esc(label)}${step ? `<template>${renderMath(step.tex)}</template>` : ''}</a>`;
  };
  return { g, symbols, t, c, E, T, Add, Choice, By, Node, Ref, base, edit };
}

function mapPage(options) {
  const { g, Node, Add, base, edit } = tools(options);
  const places = layout(g);
  const at = Object.fromEntries(places.map((p) => [p.id, p]));
  const left = Math.min(0, ...places.map((p) => p.x - Math.max(1, p.w) / 2 + 0.5));
  const cols = Math.max(0, ...places.map((p) => p.x + Math.max(1, p.w) / 2 - 0.5)) - left + 1;
  const rows = Math.max(0, ...places.map((p) => p.y + p.h / 2));
  const r = (n) => +n.toFixed(3);
  const X = (p) => r(p.x - left + 0.5);
  // A smooth line through the points, vertical at each of them.
  const path = (points) => points.map((p, i) => {
    if (!i) return `M${X(p)} ${r(p.y)}`;
    const q = points[i - 1];
    const reach = (p.y - q.y) * 0.5;
    return `C${X(q)} ${r(q.y + reach)} ${X(p)} ${r(p.y - reach)} ${X(p)} ${r(p.y)}`;
  }).join('');
  const lines = edges(g).map((e) => ({ ...e, d: path(route(at[e.from], at[e.to], places)) }));
  const equations = g.relations.map((rel) => {
    const [a, b] = rel.ends.map((id) => at[id]).sort((p, q) => p.y - q.y || p.x - q.x);
    const points = a.row === b.row ? [a, b] : route(a, b, places);
    // The sign stands in the middle of the space between the two concepts, or in the last stretch when the line goes around others.
    const free = a.row === b.row ? { x: (a.x + a.w / 2 + b.x - b.w / 2) / 2, y: a.y }
      : points.length > 2 ? { x: (points.at(-2).x + b.x) / 2, y: (points.at(-2).y + b.y) / 2 } : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return { ...rel, d: a.row === b.row ? `M${X(a)} ${r(a.y)}L${X(b)} ${r(b.y)}` : path(points), sign: free };
  });
  const above = Object.fromEntries(g.nodes.map((n) => [n.id, [...ancestors(g.by, n.id)]]));
  const inOrder = [...g.nodes].sort((a, b) => at[a.id].row - at[b.id].row || at[a.id].x - at[b.id].x);
  return `<div class="graph" style="--cols:${r(cols)};--rows:${r(rows)}" data-left="${left}" data-above="${esc(JSON.stringify(above))}">
    <svg viewBox="0 0 ${r(cols)} ${r(rows)}" preserveAspectRatio="none" aria-hidden="true">${
      each(lines, (e) => `<path d="${e.d}"${cls(e.known && 'known', e.implied && 'implied')} data-from="${e.from}" data-to="${e.to}"></path>`)}${
      each(equations, (e) => `<path d="${e.d}" class="equation" data-ends="${e.ends.join(' ')}"></path>`)}</svg>
    <ul>${each(g.nodes, (n) => `<li style="--x:${X(at[n.id])};--y:${r(at[n.id].y)}" data-index="${n.index}" data-x="${r(at[n.id].x)}">${Node(n, { editable: true })}</li>`)}${
      each(equations, (e) => `<li class="sign" style="--x:${X(e.sign)};--y:${r(e.sign.y)}"><a class="ref" href="${base}/${e.id}/" data-ends="${e.ends.join(' ')}" aria-label="${esc(e.name)}">=<template>${renderMath(e.result.tex)}</template></a></li>`)}</ul>
  </div>
  <ul class="list">${each(inOrder, (n) => `<li>${Node(n, { editable: true })}${n.parents.length ? `<span class="uses">← ${esc(n.parents.map((p) => g.by[p].name).join(', '))}</span>` : ''}</li>`)}</ul>
  ${edit ? Add({ file: MAP, list: '@concept', label: 'concept' }) : ''}`;
}

function conceptPage(slug, options) {
  const { g, symbols, c: controls, E, T, Add, Choice, By, Node, Ref, base, edit } = tools(options);
  const node = g.by[slug];
  if (!node) return null;
  const { page: c, steps, result } = node;
  const file = c?.file;
  const loose = (c?.words ?? []).map((word, i) => ({ word, i })).filter(({ word }) => !word.step);
  const ex = c?.example;
  const situation = life().find((l) => l.slug === ex?.life);
  const used = symbolsIn([...steps.map((s) => s.tex), ...(ex?.lines ?? []).map((l) => l.tex), ...[...(c?.body ?? '').matchAll(/(?<!\$)\$([^$\n]+)\$(?!\$)/g)].map((m) => m[1])], symbols);
  const inLines = symbolsIn((ex?.lines ?? []).map((l) => l.tex), symbols);
  // A value that a line works out is not listed as given.
  const solved = (ex?.lines ?? []).map((l) => symbolsIn([l.tex.split(/=|\\leftarrow/)[0]], symbols)[0]).filter((id, i) => !/\\leftarrow/.test(ex.lines[i].tex));
  const given = Object.entries(situation?.values ?? {})
    .filter(([id, v]) => (numeric(v) === null || inLines.includes(id)) && !solved.includes(id))
    .map(([id, v]) => ({ id, v, tex: symbols.find((s) => s.id === id)?.tex ?? id }));
  const values = situation ? withValues(symbols, situation.values) : symbols;
  const at = `${node.index}`;
  // An equation between two concepts has the two instead of what it builds on and leads to.
  const joins = node.ends;
  const parents = (joins ?? node.parents).map((p) => g.by[p]).filter(Boolean);
  const children = (node.children ?? []).map((p) => g.by[p]);
  const questions = node.questions ?? [];
  const equations = g.relations.filter((r) => r.ends.includes(node.id)).map((r) => ({ ...r, other: g.by[r.ends.find((id) => id !== node.id)] }));
  const mine = edit ? thoughts()[node.id] ?? [] : [];
  const only = (shown) => !shown && 'edit-only';
  // An empty section is only there while editing.
  const section = (shown, name, html) => (shown || edit ? `<section${cls(name, only(shown))}>${html}</section>` : '');

  const said = ({ word, i }, name) => `<figure class="${name}">
      <blockquote>${E({ file, path: `words.${i}.text`, item: `words.${i}`, kind: 'exact', value: word.text })}</blockquote>
      <p class="label">${T('voices.me')}, ${E({ file, path: `words.${i}.date`, kind: 'date', value: word.date })}</p>
    </figure>`;
  /** One step: formula, the reason beside it, and my words in the margin. */
  const step = ({ id, n, by = 'claude', cite }, html) => `<div class="step by-${by}"${attrs({ id, 'data-stepid': id, 'data-by-voice': by, 'data-file': file })}>
      <span class="n">${n}</span>
      <div class="step-body">${html}${by !== 'claude' ? By({ by, byPath: `@by.${id}`, cite, file, citePath: `@cite.${id}` }) : ''}${Add({ file, list: '@step', step: id, label: 'step below' })}</div>
      <div class="margin">${each((c.words ?? []).map((word, i) => ({ word, i })).filter(({ word }) => word.step === id), (w) => said(w, 'words by-me'))}${Add({ file, list: 'words', step: id, label: 'my words' })}</div>
    </div>`;

  return `<article${attrs({ 'data-concept': joins ? undefined : node.id })}>
    ${parents.length || (!node.written && edit) ? section(parents.length > 0, 'near', `${T(joins ? 'concept.joins' : 'concept.from', { as: 'p', cls: 'label' })}
      <ul>${each(parents, (p, i) => `<li>${Node(p)}${!node.written && edit ? E({ cls: 'edit-only', file: MAP, path: `${at}.from.${i}`, item: `${at}.from.${i}`, value: p.id }) : ''}</li>`)}</ul>
      ${!node.written ? Add({ file: MAP, list: `${at}.from`, label: 'a concept on the map' }) : ''}`) : ''}

    <header>
      ${joins ? `<h1 class="visually-hidden">${esc(node.name)}</h1>` : `<h1>${E({ file: MAP, path: `${at}.name`, value: node.name })}</h1>`}
      ${node.private ? `<p class="label">${esc(controls.onlyMe)}</p>` : ''}
      ${c && !joins && (c.question || edit) ? `<p${cls('question', `by-${c.questionBy}`, only(c.question))}>${E({ file, path: 'question', by: 'questionBy', value: c.question, empty: 'my question' })}${c.question ? `<span class="label"> &ensp;${Choice({ file, path: 'questionBy', value: c.questionBy })}</span>` : ''}</p>` : ''}
      ${steps.length > 1 ? `<div class="headline by-${result.by}"${attrs({ 'data-stepid': result.id, 'data-by-voice': result.by, 'data-file': file })}><div class="math-large" data-headline="${result.id}">${focusable(renderMath(result.tex, { symbols, display: true }), symbols)}</div></div>` : ''}
      ${joins ? `<p class="when by-claude"><span class="label">${T('concept.when')}</span> ${E({ file, path: 'when', kind: 'md', value: c.when, symbols })}</p>` : ''}
    </header>

    ${node.written ? `<div${cls('derivation', steps.length === 1 && 'single')} data-file="${file}">
      <p class="label by-claude">${Choice({ file, path: 'derivationBy', value: c.derivationBy })}</p>
      ${renderBody(c.body, { symbols, edit, step, ref: Ref })}
    </div>` : ''}
    ${!node.written ? Add({ file: MAP, list: '@write', step: node.id, label: 'first formula' }) : ''}

    ${c ? section(loose.length > 0, 'mine by-me', `${each(loose, (w) => said(w, 'words'))}${Add({ file, list: 'words', label: 'my words' })}`) : ''}

    ${!joins && edit ? `<section class="thoughts edit-only">${T('concept.thoughts', { as: 'h2' })}
      <ul class="plain">${each(mine, (text, i) => `<li>${E({ file: THOUGHTS, path: `${node.id}.${i}`, item: `${node.id}.${i}`, kind: 'exact', value: text, as: 'p' })}</li>`)}</ul>
      ${Add({ file: THOUGHTS, list: '@thought', step: node.id, label: 'thought' })}</section>` : ''}

    ${c && !joins ? section(c.beliefs?.length > 0, '', `${T('concept.beliefs', { as: 'h2' })}
      <ul class="beliefs">${each(c.beliefs, (b, i) => `<li class="pair">
          <div class="by-me">
            <p><s>${E({ file, path: `beliefs.${i}.was`, item: `beliefs.${i}`, kind: 'exact', value: b.was })}</s></p>
            <p class="label">${T('concept.was')}. ${T('voices.me')}, ${E({ file, path: `beliefs.${i}.date`, kind: 'date', value: b.date })}</p>
          </div>
          <div class="by-${b.by ?? 'me'}">
            <p>${E({ file, path: `beliefs.${i}.now`, kind: (b.by ?? 'me') === 'me' ? 'exact' : 'md', value: b.now, symbols })}</p>
            <p class="label">${T('concept.now')}. ${Choice({ file, path: `beliefs.${i}.by`, value: b.by ?? 'me' })}</p>
          </div>
        </li>`)}</ul>
      ${Add({ file, list: 'beliefs', label: 'corrected belief' })}`) : ''}

    ${situation ? `<section class="example">
      <h2>${E({ file: situation.file, path: 'title', value: situation.title })}</h2>
      <p class="label by-${situation.by}">${Choice({ file: situation.file, path: 'origin', set: 'origins', value: situation.origin })}. ${Choice({ file: situation.file, path: 'by', value: situation.by })}</p>
      ${situation.text ? `<p class="by-me">${E({ file: situation.file, path: 'text', kind: 'exact', value: situation.text })}</p>` : ''}
      <ul class="given">${each(given, ({ id, v, tex }) => `<li><span>${renderMath(tex, { symbols })}</span>${numeric(v) === null ? ': ' : ' = '}${E({ cls: `by-${situation.by}`, file: situation.file, path: `values.${id}`, kind: 'md', value: v, symbols })}</li>`)}</ul>
      ${each(ex.lines, (l, i) => {
        const r = checkLine(l.tex, values);
        return `${E({ as: 'div', cls: 'math', file, path: `example.lines.${i}.tex`, item: `example.lines.${i}`, kind: 'math', display: true, stacked: true, value: l.tex, symbols })}${r.status === 'wrong' ? `<p class="wrong">${esc(describe(r))}</p>` : ''}`;
      })}
      ${Add({ file, list: 'example.lines', label: 'line' })}
      ${situation.fails?.text ? `<p class="fails by-${situation.fails.by}"><span class="label">${T('concept.fails')}</span> ${E({ file: situation.file, path: 'fails.text', by: 'fails.by', kind: 'md', value: situation.fails.text, symbols })}</p>` : ''}
    </section>` : ''}

    ${equations.length ? `<section class="near">${T('concept.equals', { as: 'p', cls: 'label' })}
      <ul>${each(equations, (r) => `<li><a class="node written" href="${base}/${r.id}/"><span class="name">${esc(r.other.name)}</span><span class="result">${renderMath(r.result.tex)}</span></a></li>`)}</ul></section>` : ''}

    ${!joins ? section(questions.length > 0, '', `${T('concept.questions', { as: 'h2' })}
      <ul class="plain">${each(questions, (q) => `<li class="by-${q.by}">${E({ file: q.file, path: `${q.path}.text`, item: q.path, by: `${q.path}.by`, kind: q.by === 'me' ? 'exact' : 'md', value: q.text, symbols, as: 'p' })}${
        By({ by: q.by, byPath: `${q.path}.by`, date: q.date, file: q.file, path: `${q.path}.date` })}</li>`)}</ul>
      ${Add({ file: file ?? MAP, list: file ? 'questions' : `${at}.questions`, label: 'question' })}`) : ''}

    ${!joins ? section(children.length > 0, 'near', `${T('concept.next', { as: 'p', cls: 'label' })}
      <ul>${each(children, (p) => `<li>${Node(p)}</li>`)}</ul>
      ${Add({ file: MAP, list: '@concept', step: node.id, label: 'concept' })}`) : ''}

    ${c ? section(c.sources?.length > 0, 'sources', `<p class="label">${T('concept.sources')}: ${(c.sources ?? []).map((s, i) => `${E({ file, path: `sources.${i}.title`, item: `sources.${i}`, value: s.title })}, ${E({ file, path: `sources.${i}.date`, kind: 'date', value: s.date })}, archive/${E({ file, path: `sources.${i}.file`, value: s.file })}`).join('; ')}</p>
      ${Add({ file, list: 'sources', label: 'source conversation' })}`) : ''}

    <section class="edit-only">
      <ul class="symbols">${each(used.map((id) => symbols.find((s) => s.id === id)), (s) => `<li data-def="${s.id}">
          <span class="tex">${E({ file: SYMBOLS, path: `${s.path}.tex`, item: s.path, kind: 'math', value: s.tex, symbols: [s] })}</span>
          <span class="what">${E({ file: SYMBOLS, path: `${s.path}.name`, kind: 'md', value: s.name, symbols })}</span>
          ${situation?.values?.[s.id] !== undefined ? `<span class="value" hidden>${esc(String(situation.values[s.id]).replace(/^-/, '−'))}</span>` : ''}
        </li>`)}</ul>
      ${Add({ file: SYMBOLS, list: '@symbols', label: 'symbol' })}
    </section>
  </article>`;
}

export const render = ({ slug }, options) => (slug ? conceptPage(slug, options) : mapPage(options));
export const mainClass = ({ slug }) => (slug ? '' : 'map');
/** The addresses of all pages others can read. */
export const slugs = () => [...map().filter((m) => !m.private).map((m) => m.id), ...relations().map((r) => r.slug)];
export const title = ({ slug }) => slug && graph().by[slug]?.name;
export { conceptFile };

export function searchIndex({ mine } = {}) {
  const { nodes, relations: joins } = graph(map().filter((m) => mine || !m.private));
  const symbols = allSymbols();
  // A symbol leads to the first concept, in the order of the map, whose derivation uses it.
  const home = {};
  for (const n of [...nodes, ...joins]) for (const id of symbolsIn(n.steps.map((s) => s.tex), symbols)) home[id] ??= n;
  return [
    ...nodes.map((n) => ({ type: 'concept', to: `${n.id}/`, name: n.name, html: n.written ? renderMath(n.result.tex) : '', find: n.name })),
    ...joins.map((r) => ({ type: 'concept', to: `${r.id}/`, name: r.name, html: renderMath(r.result.tex), find: r.name })),
    ...symbols.filter((s) => home[s.id]).map((s) => ({
      type: 'symbol', to: `${home[s.id].id}/?symbol=${s.id}`, name: s.name.replace(/\$/g, ''), where: home[s.id].name,
      html: renderMath(s.tex), find: [s.name, s.tex, ...(s.also ?? [])].join(' '),
    })),
    ...nodes.flatMap((n) => [
      ...(n.page?.question ? [n.page.question] : []),
      ...(n.page?.words ?? []).map((w) => w.text),
      ...(n.page?.beliefs ?? []).flatMap((b) => [b.was, b.now]),
      ...n.questions.map((q) => q.text),
      ...(mine ? thoughts()[n.id] ?? [] : []),
    ].map((text) => ({ type: 'text', to: `${n.id}/`, name: text, where: n.name, find: text }))),
  ];
}

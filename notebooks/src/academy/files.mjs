// Turns an edit made on the page into a change to one file in content/.
// Pure functions: source text in, source text out. server.mjs does the reading and writing.
import { isScalar, isSeq, parse } from 'yaml';
import { splitFile } from '../lib/content.mjs';
import { fail, keys, isYaml, openYaml, unique as firstFree } from '../lib/yaml.mjs';
import { parseBody, editableBlocks, steps, stepId } from './markdown.mjs';
import { assertMath } from '../lib/math.mjs';
import { graph, layout, ancestors } from './graph.mjs';

/* In MDX, "{" and "<" start code. In a sentence they are characters, so they are escaped on the way in. */
const outsideMath = (text, fn) => text.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]*\$|`[^`]*`)/).map((p, i) => (i % 2 ? p : fn(p))).join('');
export const escapeProse = (t) => outsideMath(t, (p) => p.replace(/(?<!\\)([{<])/g, '\\$1'));
export const unescapeProse = (t) => outsideMath(t, (p) => p.replace(/\\([{<])/g, '$1'));

function openBlock(source, index) {
  const { head, body } = splitFile(source);
  const node = editableBlocks(parseBody(body))[Number(index)];
  if (!node) fail('This paragraph is no longer in the file. Reload the page.');
  const start = head.length + node.position.start.offset;
  const end = head.length + node.position.end.offset;
  const kind = node.type === 'math' ? 'math' : 'md';
  const value = kind === 'math' ? node.value : unescapeProse(source.slice(start, end));
  return { start, end, kind, value };
}

function checkMath(kind, value, path = '') {
  if (kind === 'math') assertMath(value);
  if (kind === 'md') for (const m of String(value).matchAll(/\$([^$\n]+)\$/g)) assertMath(m[1]);
  if (/(^|\.)(date|updated|created)$/.test(path) && !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('Write the date as year-month-day, for example 2026-12-28.');
}

/* The source named under a step lives in its tag: path "@cite.<step id>" */
const CITE = /^@cite\./;
const VOICE = /^@by\./;
const ANSWERS = { voices: ['me', 'claude', 'book'], origins: ['invented', 'life'] };
function openCite(source, path) {
  const { start } = findStep(source, path.replace(CITE, ''));
  const close = source.indexOf('>', start);
  const tag = source.slice(start, close);
  return { start, close, tag, value: /\scite="([^"]*)"/.exec(tag)?.[1] ?? '' };
}

export function readValue(source, { file, path, block }) {
  if (CITE.test(path)) return { value: openCite(source, path).value, kind: 'text' };
  if (block !== undefined) { const b = openBlock(source, block); return { value: b.value, kind: b.kind }; }
  const { doc } = openYaml(file, source);
  const value = doc.getIn(keys(path));
  return { value: value == null ? '' : String(value) };
}

const REQUIRED = /^((\d+\.)?(name|tex)|title)$/;

export function saveValue(source, { file, path, block, kind, value, original, by, byPath, step }) {
  const text = String(value).replace(/\r\n/g, '\n');
  if (kind === 'choice') {
    if (!Object.values(ANSWERS).flat().includes(text)) fail('This is not one of the answers.');
    if (VOICE.test(path)) return verify(file, setStepVoice(source, path.replace(VOICE, ''), text));
    const { doc, close } = openYaml(file, source);
    doc.setIn(keys(path), text);
    return verify(file, close());
  }
  const now = readValue(source, { file, path, block });
  if (original !== undefined && now.value !== original) fail('The file has changed since this page was opened. Copy your text, reload the page and try again.');
  let out = source;
  if (CITE.test(path)) {
    const c = openCite(source, path);
    const cite = text.trim().replace(/"/g, '”');
    out = source.slice(0, c.start) + c.tag.replace(/\s+cite="[^"]*"/, '') + (cite ? ` cite="${cite}"` : '') + source.slice(c.close);
  } else if (block !== undefined) {
    const b = openBlock(source, block);
    const trimmed = text.trim();
    checkMath(b.kind, trimmed);
    if (b.kind === 'math' && trimmed.includes('$$')) fail('Leave out the $$ signs. They are added for you.');
    const next = !trimmed ? '' : b.kind === 'math' ? `$$\n${trimmed}\n$$` : escapeProse(trimmed);
    out = source.slice(0, b.start) + next + source.slice(b.end);
    out = out.replace(/\n{3,}/g, (m, at) => (at >= splitFile(out).head.length ? '\n\n' : m));
  } else {
    if (REQUIRED.test(path) && !text.trim()) fail('This text cannot be empty.');
    checkMath(kind, text, path);
    const { doc, close } = openYaml(file, source);
    const where = keys(path);
    const node = doc.getIn(where, true);
    const clean = kind === 'exact' ? text : text.trim();
    // Numbers stay numbers, so the arithmetic check can read them.
    const typed = /^-?(0|[1-9]\d*)(\.\d+)?$/.test(clean) ? Number(clean) : clean;
    if (isScalar(node)) { node.value = typed; delete node.source; delete node.format; delete node.minFractionDigits; } else doc.setIn(where, typed);
    if (by && byPath) doc.setIn(keys(byPath), by);
    out = close();
  }
  if (by && step) out = setStepVoice(out, step, by);
  return verify(file, out);
}

function findStep(source, id) {
  const { head, body } = splitFile(source);
  const node = steps(parseBody(body)).find((n) => stepId(n) === id);
  if (!node) fail('This step is no longer in the file. Reload the page.');
  return { start: head.length + node.position.start.offset, end: head.length + node.position.end.offset };
}

function setStepVoice(source, id, by) {
  const { start } = findStep(source, id);
  const close = source.indexOf('>', start);
  let tag = source.slice(start, close).replace(/\s+by="[^"]*"/, '');
  if (by !== 'book') tag = tag.replace(/\s+cite="[^"]*"/, '');
  if (by !== 'claude') tag += ` by="${by}"`;
  return source.slice(0, start) + tag + source.slice(close);
}

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const unique = (id, taken) => firstFree(id || 'new', taken);

/** A free column for a new concept, near the concepts it builds on. */
export const columnFor = (entries, id) => layout(graph(entries)).find((p) => p.id === id).x;

export function addEntry(source, { file, list, step, value }, { today, entries = [] }) {
  const text = String(value).trim();
  if (!text) fail('There is nothing to add yet.');
  if (list === '@step') {
    assertMath(text);
    const { end } = findStep(source, step);
    const taken = steps(parseBody(splitFile(source).body)).map(stepId);
    const id = unique('step', taken);
    const block = `\n\n<Step id="${id}" by="me">\n\n$$\n${text}\n$$\n\nReason.\n\n</Step>`;
    return { source: verify(file, source.slice(0, end) + block + source.slice(end)) };
  }
  const { doc, close } = openYaml(file, source);
  const data = doc.toJS() ?? [];
  const found = () => entries.find((m) => m.name.toLowerCase() === text.toLowerCase() || m.id === text) ?? fail(`"${text}" is not on the map.`);
  const field = list.replace(/^\d+\./, '');
  const make = {
    words: () => ({ date: today, source: 'typed on the page', ...(step ? { step } : {}), text: String(value) }),
    beliefs: () => ({ date: today, by: 'me', was: String(value), now: '' }),
    questions: () => ({ date: today, by: 'me', text }),
    '@symbols': () => { assertMath(text); return { id: unique(slugify(text), data.map((s) => s.id)), tex: text, name: '' }; },
    'example.lines': () => { assertMath(text); return { tex: text }; },
    sources: () => ({ title: text, date: today, file: '' }),
    from: () => {
      const { id } = found();
      const self = entries[Number(list.split('.')[0])].id;
      if (id === self || ancestors(graph(entries).by, id).has(self)) fail(`"${text}" already builds on this concept.`);
      return id;
    },
    '@concept': () => {
      if (entries.some((m) => m.name.toLowerCase() === text.toLowerCase())) fail(`"${text}" is already on the map.`);
      const entry = { id: unique(slugify(text), entries.map((m) => m.id)), name: text, from: step ? [step] : [] };
      // Only for me until it has a derivation.
      return { ...entry, x: columnFor([...entries, entry], entry.id), private: true };
    },
  }[field];
  if (!make) fail('Nothing can be added here.');
  const entry = make();
  const path = list.startsWith('@') ? [] : keys(list);
  let seq = path.length ? doc.getIn(path, true) : doc.contents;
  if (!isSeq(seq)) { if (path.length) doc.setIn(path, doc.createNode([])); else doc.contents = doc.createNode([]); seq = path.length ? doc.getIn(path, true) : doc.contents; }
  if (!seq.items.length) seq.flow = false;
  const node = doc.createNode(entry);
  if (field === 'questions') seq.items.unshift(node); else seq.items.push(node);
  return { source: verify(file, close()) };
}

/** The file of a concept that gets its first formula. */
export function newConcept(tex, today) {
  assertMath(tex);
  return `---
question: ''
questionBy: me
created: ${today}
updated: ${today}
derivationBy: me
words: []
beliefs: []
questions: []
sources: []
---

<Step id="step" by="me">

$$
${tex.trim()}
$$

Reason.

</Step>
`;
}

export function removeEntry(source, { file, item, step }) {
  if (step) {
    const { start, end } = findStep(source, step);
    return verify(file, source.slice(0, start).trimEnd() + '\n\n' + source.slice(end).trimStart());
  }
  const { doc, close } = openYaml(file, source);
  const path = keys(item);
  if (!doc.hasIn(path)) fail('This entry is no longer in the file. Reload the page.');
  doc.deleteIn(path);
  const parent = doc.getIn(path.slice(0, -1), true);
  if (isSeq(parent) && !parent.items.length) parent.flow = true;
  return verify(file, close());
}

/** Move an entry of a list one place up (-1) or down (1). */
export function moveEntry(source, { file, item, by }) {
  const { doc, close } = openYaml(file, source);
  const path = keys(item);
  const { items } = doc.getIn(path.slice(0, -1), true);
  items.splice(path.at(-1) + by, 0, ...items.splice(path.at(-1), 1));
  return verify(file, close());
}

/** Move a step of a derivation one place up (-1) or down (1). */
export function moveStep(source, { file, step, by }) {
  const { head, body } = splitFile(source);
  const all = steps(parseBody(body)).map((n) => ({ id: stepId(n), start: head.length + n.position.start.offset, end: head.length + n.position.end.offset }));
  const at = all.findIndex((s) => s.id === step);
  if (at < 0) fail('This step is no longer in the file. Reload the page.');
  const [a, b] = [all[Math.min(at, at + by)], all[Math.max(at, at + by)]];
  if (!a || !b) return source;
  return verify(file, source.slice(0, a.start) + source.slice(b.start, b.end) + source.slice(a.end, b.start) + source.slice(a.start, a.end) + source.slice(b.end));
}

/** Refuse a change that would leave a file the site cannot read. */
function verify(file, source) {
  try {
    if (isYaml(file)) parse(source);
    else { const { front, body } = splitFile(source); parse(front); parseBody(body); }
  } catch (e) { fail(`This text would break the file, so it was not saved. ${e.message.split('\n')[0]}`); }
  return source;
}

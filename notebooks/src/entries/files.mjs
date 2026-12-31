// Turns an edit made on the page into a change to one content file.
// Pure functions: source text in, source text out. actions.mjs does the reading and writing.
import { parseDocument, isScalar, isSeq, parse } from 'yaml';
import { splitFile } from '../lib/content.mjs';
import { RICH } from './content.mjs';
import { parseBody, blocks, blockKind } from './markdown.mjs';
import { assertMath } from '../lib/math.mjs';
import { fail, keys, isYaml, openYaml, YAML_OUT, unique } from '../lib/yaml.mjs';


/* "<" would start HTML, and a "$" before an amount would start a formula. In a sentence they are
   characters, so they are escaped on the way in. A formula has no space inside its dollar signs. */
const MATH = /(\$\$[\s\S]*?\$\$|\$(?![\s$])[^$\n]*?(?<![\s\\])\$(?!\d)|`[^`]*`)/;
const outsideMath = (text, fn) => text.split(MATH).map((p, i) => (i % 2 ? p : fn(p))).join('');
export const escapeProse = (t) => outsideMath(t, (p) => p.replace(/(?<!\\)([<$])/g, '\\$1'));
export const unescapeProse = (t) => t.replace(/\\([<$])/g, '$1');

/* What the editor shows for a block, and how it is written in the file */
const quoted = (t) => t.replace(/^/gm, '> ').replace(/^> $/gm, '>');
const unquoted = (t) => t.replace(/^[ \t]*> ?/gm, '');
const SHAPE = {
  md: { open: unescapeProse, close: escapeProse },
  heading: { open: (t) => unescapeProse(t.replace(/^#{1,6}[ \t]+/, '')), close: (t, was) => `${/^#{1,6}(?=[ \t])/.exec(was)?.[0] ?? '##'} ${escapeProse(t)}` },
  quote: { open: (t) => unescapeProse(unquoted(t)), close: (t) => quoted(escapeProse(t)) },
  note: { open: (t) => unescapeProse(unquoted(t).replace(/^\s*\[!note\][ \t]*\n?/i, '')), close: (t) => `> [!NOTE]\n${quoted(escapeProse(t))}` },
  thought: { close: (t) => `> [!THOUGHT]\n${quoted(escapeProse(t))}` },
  math: { close: (t) => `$$\n${t}\n$$` },
};

SHAPE.thought.open = (t) => unescapeProse(unquoted(t).replace(/^\s*\[!thought\][ \t]*\n?/i, ''));

function openBody(source) {
  const { head, body } = splitFile(source);
  return blocks(parseBody(body)).map((node) => {
    const kind = blockKind(node);
    const text = body.slice(node.position.start.offset, node.position.end.offset);
    return { kind, text, value: kind === 'math' ? node.value : SHAPE[kind].open(text), start: head.length + node.position.start.offset, end: head.length + node.position.end.offset };
  });
}
const openBlock = (source, index) => openBody(source)[Number(index)] ?? fail('This paragraph is no longer in the file. Reload the page.');

function written(kind, value, was = '') {
  const text = String(value).replace(/\r\n/g, '\n').trim();
  if (!text) return '';
  checkMath(kind, text);
  if (kind === 'math' && text.includes('$$')) fail('Leave out the $$ signs. They are added for you.');
  return SHAPE[kind].close(kind === 'math' ? text.replace(/\n{2,}/g, '\n') : text, was);
}

function checkDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('Write the date as year-month-day, for example 2026-12-28.');
}
function checkMath(kind, value) {
  if (kind === 'math') assertMath(value);
  else for (const [i, part] of String(value).split(MATH).entries()) if (i % 2 && part.startsWith('$')) assertMath(part.replace(/^\$+|\$+$/g, ''));
}

/** Put the blocks of a body together again, one empty line between them. */
const joined = (source, texts) => `${splitFile(source).head}\n${texts.filter(Boolean).join('\n\n')}\n`;

export function readValue(source, { file, path, block }) {
  if (block !== undefined) { const { kind, value } = openBlock(source, block); return { kind, value }; }
  const value = openYaml(file, source).doc.getIn(keys(path));
  const text = value == null ? '' : String(value);
  return { value: RICH.has(path) ? unescapeProse(text) : text };
}

export function saveValue(source, { file, path, block, value, original, kind }) {
  const now = readValue(source, { file, path, block });
  if (original !== undefined && now.value !== original) fail('The text has changed since you opened it. Copy yours, reload the page and try again.');
  if (block !== undefined) {
    const b = openBlock(source, block);
    return verify(file, joined(source, openBody(source).map((o, i) => (i === Number(block) ? written(kind ?? b.kind, value, b.text) : o.text))));
  }
  const text = String(value).trim();
  if (path === 'title' && !text) fail('This text cannot be empty.');
  if (path === 'created') checkDate(text);
  if (RICH.has(path)) checkMath('md', text);
  const { doc, close } = openYaml(file, source);
  const node = doc.getIn(keys(path), true);
  const clean = RICH.has(path) ? escapeProse(text) : text;
  if (!text) doc.deleteIn(keys(path));
  else if (isScalar(node)) { node.value = clean; delete node.source; delete node.type; } else doc.setIn(keys(path), clean);
  return verify(file, close());
}

/** A new block before the block with this number. */
export function insertBlock(source, { file, block, kind, value }) {
  const text = written(kind, value);
  if (!text) fail('There is nothing to add yet.');
  const texts = openBody(source).map((o) => o.text);
  texts.splice(Number(block), 0, text);
  return verify(file, joined(source, texts));
}

/** Move a block one place up (-1) or down (1). A paragraph takes the notes beside it along. Returns its new number too. */
export function moveBlock(source, { file, block, by }) {
  const all = openBody(source);
  const at = Number(block);
  if (!all[at]) fail('This paragraph is no longer in the file. Reload the page.');
  let rows = all.map((o) => [o]);
  if (all[at].kind !== 'note') {
    rows = [];
    for (const o of all) if (o.kind === 'note' && rows.length) rows.at(-1).push(o); else rows.push([o]);
  }
  const from = rows.findIndex((r) => r[0] === all[at]);
  const to = from + by;
  if (to < 0 || to >= rows.length) return { source, block: at };
  rows.splice(to, 0, ...rows.splice(from, 1));
  const order = rows.flat();
  return { source: verify(file, joined(source, order.map((o) => o.text))), block: order.indexOf(all[at]) };
}

/* Entries */
export const slugify = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/</g, ' less than ').replace(/>/g, ' more than ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80).replace(/-$/, '');

export function newEntry(title, today) {
  const doc = parseDocument('');
  doc.contents = doc.createNode({ title: String(title).trim(), created: today, updated: today });
  return `---\n${doc.toString(YAML_OUT).trimEnd()}\n---\n`;
}

/** Change the list of entries: add at the top, remove, or move by one place. */
export function changeList(source, { add, remove, move, by }) {
  const doc = parseDocument(source ?? '');
  if (!isSeq(doc.contents)) doc.contents = doc.createNode([]);
  const list = doc.contents.items;
  const at = (slug) => list.findIndex((n) => String(n.value ?? n) === slug);
  if (add) list.unshift(doc.createNode(add));
  if (remove) list.splice(at(remove), 1);
  if (move) { const i = at(move); const to = i + by; if (to >= 0 && to < list.length) list.splice(to, 0, ...list.splice(i, 1)); }
  doc.contents.flow = !list.length;
  return doc.toString(YAML_OUT);
}

/** Refuse a change that would leave a file the site cannot read. */
function verify(file, source) {
  try {
    if (isYaml(file)) parse(source);
    else { const { front, body } = splitFile(source); parse(front); parseBody(body); }
  } catch (e) { fail(`This text would break the file, so it was not saved. ${e.message.split('\n')[0]}`); }
  return source;
}

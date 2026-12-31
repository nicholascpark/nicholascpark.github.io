// Turns an edit made on the page into a change to one content file.
// Pure functions: source text in, source text out. actions.mjs does the reading and writing.
import { parseDocument, isScalar, isSeq, parse } from 'yaml';
import { splitFile } from '../lib/content.mjs';
import { parseBody, blocks, blockKind, MARK } from './markdown.mjs';
import { assertMath } from '../lib/math.mjs';
import { fail, keys, isYaml, openYaml, YAML_OUT, unique } from '../lib/yaml.mjs';

/* "<" would start HTML, and a "$" before an amount would start a formula. In a sentence they are
   characters, so they are escaped on the way in. A formula has no space inside its dollar signs. */
const MATH = /(\$\$[\s\S]*?\$\$|(?<!\\)\$(?![\s$])[^$\n]*?(?<![\s\\])\$(?!\d)|`[^`]*`)/;
const outsideMath = (text, fn) => text.split(MATH).map((p, i) => (i % 2 ? p : fn(p))).join('');
export const escapeProse = (t) => outsideMath(t, (p) => p.replace(/(?<!\\)([<$])/g, '\\$1'));
export const unescapeProse = (t) => outsideMath(t, (p) => p.replace(/\\([<$])/g, '$1'));

/* An entry has two parts: private notes, kept as quotes that start with [!THOUGHT], and the text.
   In the editor a note is its bare words, and the text is Markdown as it is typed: "# heading", "> quote", "$$formula$$". */
const quoted = (t) => t.replace(/^/gm, '> ').replace(/^> $/gm, '>');
const asNote = (t) => `> [!THOUGHT]\n${quoted(t)}`;
const kindOf = (node) => (blockKind(node) === 'thought' ? 'thought' : 'md');
/** A formula in lines of its own stands on its own. */
export const ownLines = (t) => t.replace(/^[ \t]*\$\$([\s\S]+?)\$\$[ \t]*$/gm, (all, tex) => ['$$', tex.trim().replace(/\n{2,}/g, '\n'), '$$'].join('\n'));

function openBody(source) {
  const { body } = splitFile(source);
  return blocks(parseBody(body)).map((node) => {
    const kind = kindOf(node);
    const text = body.slice(node.position.start.offset, node.position.end.offset);
    return { kind, text, value: unescapeProse(kind === 'thought' ? text.replace(/^[ \t]*> ?/gm, '').replace(MARK, '') : text) };
  });
}
const openBlock = (source, index) => openBody(source)[Number(index)] ?? fail('This paragraph is no longer in the file. Reload the page.');

function written(kind, value) {
  const text = String(value).replace(/\r\n/g, '\n').trim();
  if (!text) return '';
  const own = kind === 'thought' ? text : ownLines(text);
  checkMath(own);
  return kind === 'thought' ? asNote(escapeProse(own)) : escapeProse(own);
}

/** Private notes first, then the text. A question and a thesis, once fields of their own, are private notes too. */
export function arranged(source) {
  const { doc, close } = openYaml('entry.md', source);
  const old = [['question', 'Question'], ['thesis', 'Thesis']].filter(([f]) => doc.has(f)).map(([f, name]) => {
    const value = String(doc.get(f) ?? '').trim();
    doc.delete(f);
    return value && { kind: 'thought', text: asNote(`${name}: ${value}`) };
  }).filter(Boolean);
  const all = openBody(source);
  const notes = all.filter((b) => b.kind === 'thought');
  if (!old.length && all.slice(0, notes.length).every((b) => b.kind === 'thought')) return source;
  return joined(old.length ? close() : source, [...old, ...notes, ...all.filter((b) => b.kind !== 'thought')].map((b) => b.text));
}

function checkDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('Write the date as year-month-day, for example 2026-12-28.');
}
function checkMath(value) {
  for (const [i, part] of value.split(MATH).entries()) if (i % 2 && part.startsWith('$')) assertMath(part.replace(/^\$+|\$+$/g, ''));
}

/** Put the blocks of a body together again, one empty line between them. */
const joined = (source, texts) => `${splitFile(source).head}\n${texts.filter(Boolean).join('\n\n')}\n`;

export function readValue(source, { file, path, block }) {
  if (block !== undefined) { const { kind, value } = openBlock(source, block); return { kind, value }; }
  const value = openYaml(file, source).doc.getIn(keys(path));
  return { value: value == null ? '' : String(value) };
}

/** With the other kind, a note becomes the end of the text, and a piece of the text the last note. */
export function saveValue(source, { file, path, block, value, original, kind }) {
  const now = readValue(source, { file, path, block });
  if (original !== undefined && now.value !== original) fail('The text has changed since you opened it. Copy yours, reload the page and try again.');
  if (block !== undefined) {
    const at = Number(block);
    if (kind && kind !== now.kind) return insertBlock(joined(source, openBody(source).filter((o, i) => i !== at).map((o) => o.text)), { file, kind, value });
    return verify(file, joined(source, openBody(source).map((o, i) => (i === at ? written(now.kind, value) : o.text))));
  }
  const text = String(value).trim();
  if (path === 'title' && !text) fail('This text cannot be empty.');
  if (path === 'created') checkDate(text);
  const { doc, close } = openYaml(file, source);
  const node = doc.getIn(keys(path), true);
  if (!text) doc.deleteIn(keys(path));
  else if (isScalar(node)) { node.value = text; delete node.source; delete node.type; } else doc.setIn(keys(path), text);
  return verify(file, close());
}

/** Something new at the end of the notes, or at the end of the text. */
export function insertBlock(source, { file, kind, value }) {
  const text = written(kind, value);
  if (!text) fail('There is nothing to add yet.');
  const all = openBody(source);
  const texts = all.map((o) => o.text);
  texts.splice(kind === 'thought' ? all.filter((o) => o.kind === 'thought').length : all.length, 0, text);
  return verify(file, joined(source, texts));
}

/** Move a block one place up (-1) or down (1) among its own kind. Returns its new number too. */
export function moveBlock(source, { file, block, by }) {
  const all = openBody(source);
  const at = Number(block);
  if (!all[at]) fail('This paragraph is no longer in the file. Reload the page.');
  const to = at + by;
  if (all[to]?.kind !== all[at].kind) return { source, block: at };
  all.splice(to, 0, ...all.splice(at, 1));
  return { source: verify(file, joined(source, all.map((o) => o.text))), block: to };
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

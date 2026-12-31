// What of the files is for everyone, and what is only for me.
// The public repository gets the first. A file with anything more is kept whole in the private one.
import { parse } from 'yaml';
import { splitFile } from './lib/content.mjs';
import { openYaml, isYaml } from './lib/yaml.mjs';
import { parseBody, blocks, blockKind, publicBody } from './entries/markdown.mjs';
import { parseBody as parseConcept, steps } from './academy/markdown.mjs';
import { citations } from './academy/graph.mjs';
import { MAP, THOUGHTS } from './academy/content.mjs';

const isEntry = (file) => file.endsWith('.md');
const isList = (file) => isYaml(file) && !file.includes('/') && file !== 'site.yaml';
const inList = (source) => (parse(source ?? '') ?? []).map(String);

/** An entry without my thoughts, or null when nothing is left to read. */
function publicEntry(source) {
  const { head, body } = splitFile(source);
  if (!blocks(parseBody(body)).some((n) => blockKind(n) === 'thought')) return body.trim() ? source : null;
  const text = publicBody(body);
  return text.trim() ? `${head}\n${text}\n` : null;
}

/** Take the entries of a list for which `gone` holds out of it. */
function without(file, source, gone) {
  const { doc, close } = openYaml(file, source);
  const items = doc.contents?.items ?? [];
  const kept = items.filter((n) => !gone(n));
  if (kept.length === items.length) return { doc, close, text: source };
  doc.contents.items = kept;
  if (!kept.length) doc.contents.flow = true;
  return { doc, close, text: close() };
}

/** The public text of every file. full: Map of file to text. */
export function publicFiles(full) {
  const out = new Map();
  for (const [file, text] of full) if (isEntry(file)) { const t = publicEntry(text); if (t !== null) out.set(file, t); }
  for (const [file, text] of full) {
    if (isEntry(file) || file === THOUGHTS) continue;
    if (isList(file)) out.set(file, without(file, text, (n) => !out.has(`${file.slice(0, -5)}/${n.value ?? n}.md`)).text);
    else if (file === MAP) out.set(file, publicMap(full, text));
    else out.set(file, text);
  }
  return out;
}

function publicMap(full, source) {
  // A concept that a published derivation cites is not hidden.
  const used = new Set();
  for (const [file, text] of full) {
    if (!file.endsWith('.mdx')) continue;
    const tree = parseConcept(splitFile(text).body);
    if (steps(tree).length) { used.add(file.replace(/^.*\/|\.mdx$/g, '')); for (const c of citations(tree)) used.add(c.to); }
  }
  const hidden = new Set((parse(source) ?? []).filter((m) => m.private && !used.has(m.id)).map((m) => m.id));
  if (!hidden.size && !/^\s*private:/m.test(source)) return source;
  const { doc, close } = without(MAP, source, (n) => hidden.has(n.get('id')));
  for (const n of doc.contents.items) {
    n.delete('private');
    const from = n.get('from');
    if (from?.items) from.items = from.items.filter((f) => !hidden.has(f.value ?? f));
  }
  return close();
}

/** The same entry, whatever its date of change says. */
export const sameText = (file, a, b) => a !== undefined && b !== undefined && a !== null && b !== null
  && (a === b || (/\.mdx?$/.test(file) && undated(a) === undated(b)));
const undated = (text) => text.replace(/^updated: .*$/m, '');

/** Put the two together again. When the public file was changed somewhere else, my thoughts are added to that version. */
export function mergeFiles(pub, priv) {
  const full = new Map(pub);
  for (const [file, text] of priv) {
    if (!pub.has(file) || sameText(file, publicEntryOf(file, text), pub.get(file))) full.set(file, text);
    else if (isEntry(file)) full.set(file, addThoughts(pub.get(file), text));
  }
  for (const [file, text] of priv) if (isList(file) && pub.has(file)) full.set(file, mergeList(file, pub.get(file), text, (slug) => full.has(`${file.slice(0, -5)}/${slug}.md`)));
  if (priv.has(MAP) && pub.has(MAP)) {
    full.set(MAP, priv.get(MAP));
    if (publicMap(full, priv.get(MAP)) !== pub.get(MAP)) full.set(MAP, mergeMap(pub.get(MAP), priv.get(MAP)));
  }
  return full;
}
const publicEntryOf = (file, text) => (isEntry(file) ? publicEntry(text) : null);

function addThoughts(pub, priv) {
  const { head, body } = splitFile(pub);
  const texts = (source) => { const b = splitFile(source).body; return blocks(parseBody(b)).map((n) => ({ kind: blockKind(n), text: b.slice(n.position.start.offset, n.position.end.offset) })); };
  const out = texts(`${head}${body}`).map((b) => b.text);
  let after = null;
  for (const b of texts(priv)) {
    if (b.kind === 'thought') {
      const at = after === null ? 0 : out.indexOf(after) + 1 || out.length;
      out.splice(at, 0, b.text);
    }
    after = b.text;
  }
  return `${head}\n${out.join('\n\n')}\n`;
}

function mergeList(file, pub, priv, exists) {
  const known = inList(pub);
  const mine = inList(priv);
  const same = mine.filter((s) => known.includes(s));
  if (same.length === known.length && same.every((s, i) => s === known[i]) && mine.every((s) => known.includes(s) || exists(s))) return priv;
  const { doc, close } = openYaml(file, pub);
  if (!doc.contents?.items) doc.contents = doc.createNode([]);
  mine.forEach((slug, i) => { if (!known.includes(slug) && exists(slug)) doc.contents.items.splice(Math.min(i, doc.contents.items.length), 0, doc.createNode(slug)); });
  doc.contents.flow = false;
  return close();
}

function mergeMap(pub, priv) {
  const { doc, close } = openYaml(MAP, pub);
  const known = new Map(doc.contents.items.map((n) => [n.get('id'), n]));
  const mine = openYaml(MAP, priv).doc.contents.items;
  const hidden = mine.filter((n) => n.get('private') && !known.has(n.get('id')));
  if (!hidden.length) return pub;
  const names = new Set(hidden.map((n) => n.get('id')));
  doc.contents.items.push(...hidden);
  // What builds on a hidden concept has lost that line in the public file.
  for (const n of mine) {
    const from = n.get('from')?.items?.map((f) => f.value ?? f).filter((f) => names.has(f)) ?? [];
    const twin = known.get(n.get('id'));
    for (const f of from) if (twin && twin.get('from')?.items) twin.get('from').items.push(doc.createNode(f));
  }
  return close();
}

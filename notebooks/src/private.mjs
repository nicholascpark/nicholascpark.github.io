// What of the files is for everyone, and what is only for me.
// Entries: the private repository has every entry as I am writing it, the public one has what I published of it.
// RL Academy: the public repository has the files. One with anything unfinished is also kept whole in the private one.
import { parse, stringify } from 'yaml';
import { splitFile } from './lib/content.mjs';
import { openYaml } from './lib/yaml.mjs';
import { parseBody as parseConcept, steps } from './academy/markdown.mjs';
import { citations } from './academy/graph.mjs';
import { MAP, THOUGHTS } from './academy/content.mjs';
import { PUBLISHED, toPublish } from './entries/published.mjs';

const ACADEMY = 'rl-academy';
const inList = (source) => (parse(source ?? '') ?? []).map(String);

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

export function publicMap(full, source) {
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

/** Both repositories as one set of files. */
export const combine = (collection, pub, priv) => (collection === ACADEMY ? combineAcademy(pub, priv) : combineEntries(`${collection}.yaml`, pub, priv));

/** The files of each repository. pub: what is in the public one now. */
export function split(collection, full, pub) {
  const { open, hidden } = collection === ACADEMY ? splitAcademy(full) : splitEntries(`${collection}.yaml`, full, pub);
  // A new date alone is no reason to publish: it would show that I am working on something.
  if (collection === ACADEMY) for (const [file, text] of open) if (sameText(file, text, pub.get(file))) open.set(file, pub.get(file));
  return { open, hidden };
}

/* Entries */
function combineEntries(list, pub, priv) {
  const full = new Map(priv);
  for (const [file, text] of pub) {
    if (file === list) continue;
    full.set(PUBLISHED + file, text);
    if (!full.has(file)) full.set(file, text);
  }
  const order = inList(priv.get(list) ?? pub.get(list));
  const more = inList(pub.get(list)).filter((s) => !order.includes(s));
  full.set(list, more.length || !priv.has(list) ? stringify([...more, ...order]) : priv.get(list));
  return full;
}

function splitEntries(list, full, pub) {
  const open = new Map(); const hidden = new Map();
  for (const [file, text] of full) if (file.startsWith(PUBLISHED)) open.set(file.slice(PUBLISHED.length), text); else hidden.set(file, text);
  const order = inList(full.get(list)).filter((slug) => open.has(`${list.slice(0, -5)}/${slug}.md`));
  const now = pub.get(list);
  open.set(list, now !== undefined && String(inList(now)) === String(order) ? now : stringify(order));
  return { open, hidden };
}

/* RL Academy */
function splitAcademy(full) {
  const open = new Map(full);
  open.delete(THOUGHTS);
  if (open.has(MAP)) open.set(MAP, publicMap(full, full.get(MAP)));
  return { open, hidden: new Map([...full].filter(([file, text]) => open.get(file) !== text)) };
}

function combineAcademy(pub, priv) {
  const full = new Map([...pub, ...[...priv].filter(([file]) => file === THOUGHTS || file === MAP)]);
  if (priv.has(MAP) && pub.has(MAP) && publicMap(full, priv.get(MAP)) !== pub.get(MAP)) full.set(MAP, mergeMap(pub.get(MAP), priv.get(MAP)));
  return full;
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

/** For the build: whatever was put in the public repository by mistake is still not shown. */
export function onlyPublic(files) {
  const out = new Map([...files].filter(([file]) => file !== THOUGHTS && !file.startsWith(PUBLISHED)));
  if (out.has(MAP)) out.set(MAP, publicMap(files, files.get(MAP)));
  return new Map([...out].map(([file, text]) => [file, file.endsWith('.md') ? toPublish(text) : text]));
}

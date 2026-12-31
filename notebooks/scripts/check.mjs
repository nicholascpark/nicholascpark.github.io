// Checks RL Academy: arithmetic, formulas, symbols, citations between concepts.
import { visit } from 'unist-util-visit';
import { useStore } from '../src/lib/content.mjs';
import { life, map, symbols as allSymbols, concepts, relations } from '../src/academy/content.mjs';
import { graph, cycle } from '../src/academy/graph.mjs';
import { folderStore } from './folder.mjs';
import { annotate, assertMath } from '../src/lib/math.mjs';
import { parseBody, steps, stepId } from '../src/academy/markdown.mjs';
import { checkLine, describe, withValues } from '../src/lib/arithmetic.mjs';

useStore(folderStore());
const problems = [];
const lines = [];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VOICES = ['me', 'claude', 'book'];
const symbols = allSymbols();
const situations = life();
const g = graph();

const twice = (list) => [...new Set(list.filter((x, i) => list.indexOf(x) !== i))];
for (const id of twice(map().map((m) => m.id))) problems.push(`map.yaml: "${id}" is there twice.`);
for (const id of twice(symbols.map((s) => s.id))) problems.push(`symbols.yaml: the id "${id}" is there twice.`);
const spelled = (tex) => String(tex).replace(/\s/g, '');
for (const tex of twice(symbols.flatMap((s) => [s.tex, ...(s.also ?? [])]).map(spelled))) problems.push(`symbols.yaml: ${tex} has two meanings.`);
for (const c of concepts()) if (!g.by[c.slug]) problems.push(`${c.file}: "${c.slug}" is not in map.yaml.`);

const circle = cycle(g);
if (circle) problems.push(`These concepts use each other in a circle: ${circle.join(' < ')}`);
for (const r of relations()) {
  const at = (m) => problems.push(`${r.file}: ${m}`);
  if (map().some((m) => m.id === r.slug)) at('a concept has the same id.');
  if (r.between?.length !== 2 || r.between[0] === r.between[1]) at('"between" needs two concepts.');
  for (const id of r.between ?? []) if (!map().some((m) => m.id === id)) at(`"${id}" is not on the map.`);
  if (!r.when) at('"when" is missing: the condition under which the equation holds. Write "always" if there is none.');
}
for (const m of map()) if (typeof m.x !== 'number') problems.push(`map.yaml: "${m.id}" has no column.`);

const checker = (at) => {
  const math = (tex, where) => {
    try { assertMath(tex); } catch (e) { at(`${where}: ${e.message}`); return; }
    const left = [];
    annotate(tex, symbols, left);
    if (left.length) at(`${where}: ${[...new Set(left)].join(', ')} is not in symbols.yaml:  ${tex}`);
  };
  return { math, text: (t, where) => { for (const m of String(t ?? '').matchAll(/\$([^$\n]+)\$/g)) math(m[1], where); } };
};
for (const s of symbols) {
  const at = (m) => problems.push(`symbols.yaml: ${m}`);
  if (!s.name) at(`${s.tex} needs a name.`);
  checker(at).text(s.name, s.tex);
}

for (const node of [...g.nodes, ...g.relations]) {
  const file = node.page?.file ?? 'map.yaml';
  const at = (m) => problems.push(`${file}: ${node.page ? '' : `${node.id}: `}${m}`);
  if (!node.name) at('the name is missing.');
  for (const q of node.questions ?? []) if (!VOICES.includes(q.by) || !DATE.test(q.date) || !q.text) at(`a question needs by, date and text: "${String(q.text).slice(0, 40)}"`);
  const c = node.page;
  if (!node.written) {
    const from = map()[node.index].from ?? [];
    for (const p of from) if (!g.by[p]) at(`builds on "${p}", which is not on the map.`);
    if (!c) continue;
  }
  const { math, text } = checker(at);
  text(c.when, 'when');
  const tree = parseBody(c.body);
  const ids = steps(tree).map(stepId);
  for (const id of twice(ids)) at(`two steps have the id "${id}".`);
  if (c.result && !ids.includes(c.result)) at(`"result" names a step that does not exist: ${c.result}`);
  visit(tree, (n) => n.type === 'math' || n.type === 'inlineMath', (n) => math(n.value, 'derivation'));
  visit(tree, 'link', (n) => { if (n.url.startsWith('#') && !ids.includes(n.url.slice(1))) at(`cites a step that does not exist: ${n.url}`); });
  for (const { to, step } of node.cited) {
    if (to === node.id || g.by[to]?.ends?.includes(node.id)) at(`cites its own result: ${to}`);
    else if (!g.by[to]) at(`cites "${to}", which is not on the map.`);
    else if (step && !g.by[to].steps.some((s) => s.id === step)) at(`cites a step that does not exist: ${to}#${step}`);
  }
  for (const s of steps(tree)) {
    const kinds = s.children.map((n) => n.type);
    if (!kinds.includes('math') || !kinds.includes('paragraph')) at(`step "${stepId(s)}" needs a formula and a reason.`);
  }

  const ex = c.example;
  if (ex) {
    const situation = situations.find((l) => l.slug === ex.life);
    if (!situation) at(`the example points to life/${ex.life}.yaml, which does not exist.`);
    for (const l of ex.lines) {
      math(l.tex, 'example');
      const r = checkLine(l.tex, withValues(symbols, situation?.values));
      if (r.status === 'ok') lines.push(`  ok  ${l.tex}`);
      else at(r.status === 'wrong' ? `this line does not add up:  ${l.tex}  (${describe(r)})` : `this line could not be checked:  ${l.tex}`);
    }
  }
  for (const w of c.words ?? []) {
    if (!w.text || !DATE.test(w.date) || !w.source) at(`my words need text, date and source: "${String(w.text).slice(0, 40)}"`);
    if (w.step && !ids.includes(w.step)) at(`my words point to a step that does not exist: ${w.step}`);
  }
  for (const b of c.beliefs ?? []) if (!b.was || !b.now || !DATE.test(b.date)) at(`a corrected belief needs was, now and date: "${String(b.was).slice(0, 40)}"`);
}

for (const l of situations) {
  const at = (m) => problems.push(`${l.file}: ${m}`);
  if (!['invented', 'life'].includes(l.origin)) at('origin must be "invented" or "life".');
  if (l.origin === 'life' && l.by !== 'me') at('a situation from my life must be in my words ("by: me").');
  if (!l.fails?.text) at('"fails" is missing: where the comparison fails.');
  for (const id of Object.keys(l.values ?? {})) if (!symbols.some((s) => s.id === id)) at(`"${id}" is not in symbols.yaml.`);
}

console.log(`Arithmetic checked:\n${lines.join('\n')}`);
if (problems.length) {
  console.log(`\n${problems.length} to fix:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exitCode = 1;
} else console.log('No problems found.');

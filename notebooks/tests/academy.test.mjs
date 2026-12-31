import test from 'node:test';
import assert from 'node:assert/strict';
import { annotate, renderMath, stack } from '../src/lib/math.mjs';
import { checkLine, evaluate } from '../src/lib/arithmetic.mjs';
import { renderText, parseBody, steps, stepId, editableBlocks } from '../src/academy/markdown.mjs';
import { splitFile, useStore } from '../src/lib/content.mjs';
import { graph, layout, edges, route, cycle } from '../src/academy/graph.mjs';
import { readValue, saveValue, addEntry, removeEntry, newConcept, escapeProse, unescapeProse } from '../src/academy/files.mjs';

useStore({ get: () => undefined, files: () => [] });
const file = 'rl-academy/concepts/x.mdx';
const source = `---
name: X
question: How far off?
questionBy: claude
formula: a = b
# a comment that must stay
symbols:
  - id: now
    tex: V(S_t)
    name: Value
    meaning: The $a$ one.
    value: 6
words: []
questions:
  - date: 2026-01-01
    by: claude
    text: Why?
---

First paragraph.

<Step id="one" by="book" cite="section 3.3">

$$
G_t = 1
$$

Because of it.

</Step>
`;
const symbols = [
  { id: 'v', tex: 'V', value: 'a function' }, { id: 'now', tex: 'V(S_t)', value: 6 }, { id: 'next', tex: 'V(S_{t+1})', value: 3 },
  { id: 's', tex: 'S_t' }, { id: 't', tex: 't' }, { id: 'g', tex: '\\gamma', value: 0.9 }, { id: 'r', tex: 'R_{t+1}', value: 2 },
  { id: 'd', tex: '\\delta_t', value: -1.3 }, { id: 'a', tex: '\\alpha', value: 0.1 },
];

test('symbols: longest match, nested symbols, no partial names', () => {
  assert.equal(annotate('V(S_t)', symbols), '\\htmlData{sym=now}{V(\\htmlData{sym=s}{S_{\\htmlData{sym=t}{t}}})}');
  assert.equal(annotate('\\gamma^2', symbols), '\\htmlData{sym=g}{\\gamma}^2');
  assert.match(renderMath('\\gamma V(S_{t+1})', { symbols, strict: true }), /data-sym="next"/);
});
test('only htmlData is trusted', () => {
  assert.doesNotMatch(renderMath('\\href{javascript:alert(1)}{x}'), /<a /);
});
test('arithmetic: right, wrong, update arrow', () => {
  const line = '\\delta_t = R_{t+1} + \\gamma V(S_{t+1}) - V(S_t) = 2 + 0.9(3) - 6 = ';
  assert.equal(checkLine(`${line}-1.3`, symbols).status, 'ok');
  assert.equal(checkLine(`${line}-1.2`, symbols).status, 'wrong');
  assert.equal(checkLine('V(S_t) \\leftarrow V(S_t) + \\alpha \\delta_t = 6 + 0.1(-1.3) = 5.87', symbols).status, 'ok');
  assert.equal(evaluate('\\frac{1}{2}(4)^2 - 3'), 5);
  assert.equal(evaluate('2 - 3 - 4'), -5);
});
test('worked lines break before each later "="', () => {
  assert.equal(stack('a = b = c'), '\\begin{aligned}a &= b \\\\&= c\\end{aligned}');
});
test('text keeps "<" and "{"', () => { assert.match(renderText('if a <b> {c}'), /a &#x3C;b> \{c\}/); });
test('prose is escaped outside math only', () => {
  const t = 'a < b and {c} but $\\{x\\}_{t}$';
  assert.equal(escapeProse(t), 'a \\< b and \\{c} but $\\{x\\}_{t}$');
  assert.equal(unescapeProse(escapeProse(t)), t);
});
test('front matter edit changes one value and keeps comments and body', () => {
  const out = saveValue(source, { file, path: 'question', value: 'How: "far" #off?', kind: 'text', original: 'How far off?', by: 'me', byPath: 'questionBy' });
  assert.equal(readValue(out, { file, path: 'question' }).value, 'How: "far" #off?');
  assert.equal(readValue(out, { file, path: 'questionBy' }).value, 'me');
  assert.match(out, /# a comment that must stay/);
  assert.equal(splitFile(out).body, splitFile(source).body);
});
test('body edits: paragraph, formula, voice of a step', () => {
  let out = saveValue(source, { file, block: 0, value: 'New {text} < 3.', original: 'First paragraph.' });
  assert.match(out, /New \\\{text\} \\< 3\./);
  out = saveValue(out, { file, block: 1, value: 'G_t = 2', original: 'G_t = 1', step: 'one', by: 'me' });
  assert.match(out, /\$\$\nG_t = 2\n\$\$/);
  assert.match(out, /<Step id="one" by="me">/);
  assert.equal(editableBlocks(parseBody(splitFile(out).body)).length, 3);
});
test('the source under a step can be edited', () => {
  const out = saveValue(source, { file, path: '@cite.one', value: 'section 9', original: 'section 3.3' });
  assert.match(out, /<Step id="one" by="book" cite="section 9">/);
  assert.equal(readValue(out, { file, path: '@cite.one' }).value, 'section 9');
});
test('whose words: a label is one of the fixed answers', () => {
  assert.match(saveValue(source, { file, path: '@by.one', kind: 'choice', value: 'me' }), /<Step id="one" by="me">/);
  assert.match(saveValue(source, { file, path: 'questionBy', kind: 'choice', value: 'me' }), /questionBy: me/);
  assert.throws(() => saveValue(source, { file, path: 'questionBy', kind: 'choice', value: 'Bob' }), /answers/);
});
test('bad edits are refused', () => {
  assert.throws(() => saveValue(source, { file, block: 1, value: '\\frac{1', original: 'G_t = 1' }), /KaTeX/);
  assert.throws(() => saveValue(source, { file, path: 'question', value: 'x', original: 'something else' }), /changed/);
  assert.throws(() => saveValue(source, { file, path: 'questions.0.date', value: 'yesterday' }), /year-month-day/);
  assert.throws(() => saveValue(source, { file, path: 'title', value: ' ' }), /empty/);
});
test('my words are kept exactly', () => {
  const said = '  so its like... V is *wrong* by <that> much?\nright';
  const { source: out } = addEntry(source, { file, list: 'words', step: 'one', value: said }, { today: '2026-02-02' });
  assert.equal(readValue(out, { file, path: 'words.0.text' }).value, said);
  assert.equal(readValue(out, { file, path: 'words.0.step' }).value, 'one');
});
test('add and remove entries and steps', () => {
  let out = addEntry(source, { file, list: 'questions', value: 'New one?' }, { today: '2026-02-02' }).source;
  assert.equal(readValue(out, { file, path: 'questions.0.text' }).value, 'New one?');
  assert.equal(readValue(out, { file, path: 'questions.0.by' }).value, 'me');
  out = removeEntry(out, { file, item: 'questions.0' });
  assert.equal(readValue(out, { file, path: 'questions.0.text' }).value, 'Why?');
  out = addEntry(out, { file, list: '@step', step: 'one', value: 'a = b' }, { today: '2026-02-02' }).source;
  assert.deepEqual(steps(parseBody(splitFile(out).body)).map(stepId), ['one', 'step']);
  out = removeEntry(out, { file, step: 'one' });
  assert.deepEqual(steps(parseBody(splitFile(out).body)).map(stepId), ['step']);
});

const page = (slug, reasons) => ({ slug, file: `concepts/${slug}.mdx`, body: reasons.map((r, i) => `<Step id="s${i + 1}">\n\n$$\na = ${i}\n$$\n\n${r}\n\n</Step>`).join('\n\n') });
const entries = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D', from: ['c'] }, { id: 'k', name: 'K', from: [] }, { id: 'e', name: 'E', from: ['d', 'k'] }];
const pages = [page('a', ['Definition.']), page('b', ['From [step](a#s1).', 'From [step](#s1).']), page('c', ['From [step](a#s1).', '[step](b#s2), substituted.'])];
const g = graph(entries, pages, []);

test('map: every citation is a line, and implied ones are marked', () => {
  assert.deepEqual(g.by.c.parents, ['a', 'b']);
  assert.deepEqual(g.by.a.children, ['b', 'c']);
  assert.deepEqual(edges(g).map((e) => `${e.from}${e.to}${e.implied ? ' implied' : ''}`), ['ab', 'ac implied', 'bc', 'cd', 'de', 'ke']);
  assert.deepEqual(edges(g).map((e) => e.known), [true, true, true, false, false, false]);
  assert.equal(g.by.c.result.id, 's2');
});
test('map: an equation joins two concepts without a direction', () => {
  const joined = graph([...entries, { id: 'z', name: 'Z' }], [...pages, page('z', ['By [step](a-is-k#s1).'])], [{ ...page('a-is-k', ['From [step](a#s1).']), between: ['a', 'k'] }]);
  assert.deepEqual(joined.relations.map((r) => r.name), ['A, K']);
  assert.equal(joined.by.k.parents.length, 0);
  assert.deepEqual(joined.by.z.parents, ['a', 'k']);
  assert.equal(joined.by['a-is-k'].result.id, 's1');
  assert.equal(cycle(joined), null);
});
test('map: a line goes around the concepts between its ends', () => {
  const at = (id, x, row, w = 1) => ({ id, x, row, y: row + 0.5, w, h: 1 });
  const places = [at('a', 1, 0), at('b', 1, 1), at('c', 1, 2), at('d', 2.02, 1)];
  const [, middle] = route(places[0], places[2], places);
  assert.ok(Math.abs(middle.x - 1) > 0.5 && Math.abs(middle.x - 2.02) > 0.5);
  assert.equal(route(places[0], at('e', 3, 1), places).length, 2);
});
test('map: always below what it uses; names never overlap; adding one moves nothing', () => {
  const rows = Object.fromEntries(layout(g).map((p) => [p.id, p.row]));
  assert.deepEqual(rows, { a: 0, b: 1, c: 2, d: 3, k: 3, e: 4 });
  const fixed = entries.map((e) => ({ ...e, x: layout(g).find((p) => p.id === e.id).x }));
  const more = layout(graph([...fixed, { id: 'f', name: 'F', from: ['c'] }, { id: 'h', name: 'H', from: ['c'] }], pages, []));
  for (const e of fixed) assert.equal(more.find((p) => p.id === e.id).x, e.x);
  apart(more);
});
const apart = (at) => at.forEach((p, i) => at.slice(i + 1).forEach((q) => assert.ok(p.row !== q.row || Math.abs(p.x - q.x) >= (p.w + q.w) / 2 - 1e-9)));
test('map: 60 concepts stay apart, also when their columns are the same', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ id: `n${i}`, name: `Concept ${i}`, from: i ? [`n${Math.floor((i - 1) / 3)}`] : [] }));
  apart(layout(graph(many, [], [])));
  apart(layout(graph(many.map((m) => ({ ...m, x: 1 })), [], [])));
});
test('map: a circle is found and does not break the page', () => {
  const round = graph([{ id: 'a', from: ['b'] }, { id: 'b', from: ['a'] }], [], []);
  assert.ok(cycle(round));
  assert.equal(layout(round).length, 2);
  assert.equal(edges(round).length, 2);
});
test('concepts on the map: add with a column, refuse twins and circles', () => {
  const file = 'rl-academy/map.yaml';
  const yaml = '- id: a\n  name: A\n  x: 0\n  from: []\n- id: b\n  name: B\n  x: 0\n  from: [a]\n';
  const known = [{ id: 'a', name: 'A', x: 0, from: [] }, { id: 'b', name: 'B', x: 0, from: ['a'] }];
  const out = addEntry(yaml, { file, list: '@concept', step: 'a', value: 'New idea' }, { today: '2026-02-02', entries: known }).source;
  assert.match(out, /- id: new-idea\n  name: New idea\n  from:\n    - a\n  x: 0\.[57]/);
  assert.throws(() => addEntry(yaml, { file, list: '@concept', value: 'b' }, { entries: known }), /already/);
  assert.throws(() => addEntry(yaml, { file, list: '0.from', value: 'B' }, { entries: known }), /already builds/);
  assert.throws(() => addEntry(yaml, { file, list: '1.from', value: 'Nope' }, { entries: known }), /not on the map/);
});
test('a first formula makes a file the notebook can read', () => {
  const made = newConcept('a = b', '2026-02-02');
  assert.deepEqual(steps(parseBody(splitFile(made).body)).map(stepId), ['step']);
  assert.throws(() => newConcept('\\frac{1', '2026-02-02'), /KaTeX/);
});

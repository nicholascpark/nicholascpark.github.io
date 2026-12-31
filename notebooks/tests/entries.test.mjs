import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createActions } from '../src/editor/actions.mjs';
import { requests } from '../src/entries/actions.mjs';
import { arranged, insertBlock, moveBlock, readValue, saveValue, slugify } from '../src/entries/files.mjs';
import { parseBody, blocks, renderBlock, publicBody } from '../src/entries/markdown.mjs';
import { toPublish } from '../src/entries/published.mjs';
import { splitFile } from '../src/lib/content.mjs';

const file = 'writings/a.md';
const head = '---\ntitle: A\ncreated: 2026-01-02\nupdated: 2026-01-02\n---\n';
const doc = (...parts) => `${head}\n${parts.join('\n\n')}\n`;
const text = (source) => splitFile(source).body.trim().split('\n\n');
const show = (source) => blocks(parseBody(splitFile(source).body)).map((n) => renderBlock(n)).join('');
const memory = () => { let v; return { get: () => v, set: (x) => { v = JSON.parse(JSON.stringify(x)); } }; };
const store = (files = { 'writings.yaml': '[]\n' }) => ({ all: files, get: (f) => files[f], files: () => Object.keys(files), set(c) { for (const [f, t] of Object.entries(c)) if (t === null) delete files[f]; else files[f] = t; } });

test('what is typed is read back as it was typed, and drawn as Markdown', () => {
  const typed = ['It cost $5, then $10 <b> & 2 < 3, with $x^2$.', '# A # heading', '> One\n>\n> Two $5', '$$\na = b\n+ c < d\n$$', '- one\n- two'];
  let source = head;
  typed.forEach((value) => { source = insertBlock(source, { file, kind: 'md', value }); });
  source = insertBlock(source, { file, kind: 'thought', value: 'Mine, $5\nsecond line' });
  ['Mine, $5\nsecond line', ...typed].forEach((value, block) => {
    assert.deepEqual(readValue(source, { file, block }), { kind: block ? 'md' : 'thought', value });
    // Saving the same text again changes nothing.
    assert.equal(saveValue(source, { file, block, value, original: value }), source);
  });
  const html = show(source);
  assert.match(html, /It cost \$5, then \$10 &#x3C;b> &#x26; 2 &#x3C; 3/);
  assert.equal(html.match(/class="imath"/g).length, 1);
  assert.match(html, /<h2>A # heading<\/h2>[\s\S]*<blockquote>[\s\S]*class="math"[\s\S]*<ul>/);
  assert.doesNotMatch(html, /\[!THOUGHT\]/);
  // All of it can be typed at once, a formula in one line too.
  source = insertBlock(head, { file, kind: 'md', value: '## A\n\ntext\n\n$$x < 1$$\n\nmore' });
  assert.deepEqual(text(source), ['## A', 'text', '$$\nx < 1\n$$', 'more']);
});

test('HTML that is typed stays text', () => {
  const source = insertBlock(head, { file, kind: 'md', value: '<script>alert(1)</script>\n\n[x](javascript:alert(1)) <img src=x onerror=alert(1)>' });
  assert.doesNotMatch(show(source), /<script|<img|javascript/);
  assert.doesNotMatch(show(`${head}\n<img src=x onerror=alert(1)>\n`), /<img/);
});

test('an empty line makes two paragraphs, an empty text removes the block', () => {
  let source = saveValue(doc('one', 'two'), { file, block: 0, value: 'one\n\nx\n\ny', original: 'one' });
  assert.deepEqual(text(source), ['one', 'x', 'y', 'two']);
  source = saveValue(source, { file, block: 0, value: '' });
  assert.deepEqual(text(source), ['x', 'y', 'two']);
});

test('a block moves among its own kind', () => {
  const source = doc('> [!THOUGHT]\n> n', 'one', 'two');
  const down = moveBlock(source, { file, block: 1, by: 1 });
  assert.deepEqual(text(down.source), ['> [!THOUGHT]\n> n', 'two', 'one']);
  assert.equal(down.block, 2);
  for (const [block, by] of [[0, 1], [0, -1], [1, -1], [2, 1]]) assert.equal(moveBlock(source, { file, block, by }).source, source);
});

test('a text that changed in the meantime is not overwritten', () => {
  assert.throws(() => saveValue(doc('new'), { file, block: 0, value: 'mine', original: 'old' }), /has changed/);
});

test('entries: add, move, remove, and undo each step', () => {
  const s = store();
  const a = createActions(s, memory(), requests);
  assert.deepEqual(a.add({ list: 'writings', value: 'First: “one”' }), { slug: 'first-one' });
  a.add({ list: 'writings', value: '생각' });
  a.add({ list: 'writings', value: '생각' });
  const order = () => s.all['writings.yaml'].trim().split('\n').map((l) => l.replace('- ', ''));
  const names = order();
  assert.equal(names.length, 3);
  assert.equal(new Set(names).size, 3);
  a.move({ file: 'writings/first-one.md', by: -1 });
  assert.equal(order()[1], 'first-one');
  const kept = s.all['writings/first-one.md'];
  a.remove({ file: 'writings/first-one.md' });
  assert.equal(s.all['writings/first-one.md'], undefined);
  a.undo();
  assert.equal(s.all['writings/first-one.md'], kept);
  for (let i = 0; i < 4; i++) a.undo();
  assert.deepEqual(s.all, { 'writings.yaml': '[]\n' });
  assert.throws(() => a.undo(), /nothing to undo/);
});

test('a bad formula or date is refused', () => {
  assert.throws(() => insertBlock(head, { file, kind: 'md', value: '$$\\frac{1$$' }), /cannot read/);
  assert.throws(() => saveValue(head, { file, path: 'created', value: 'May' }), /year-month-day/);
  assert.equal(slugify('Élan & “Why?”'), 'elan-why');
});

test('a subtitle is read back and emptied', () => {
  let source = saveValue(head, { file, path: 'subtitle', value: 'A: "b" $5', original: '' });
  assert.equal(readValue(source, { file, path: 'subtitle' }).value, 'A: "b" $5');
  source = saveValue(source, { file, path: 'subtitle', value: '' });
  assert.doesNotMatch(source, /subtitle/);
  assert.equal(slugify('A < B: Can\'t "it"'), 'a-less-than-b-cant-it');
});

test('a question and a thesis become private notes, word for word', () => {
  const old = `---\ntitle: A\nquestion: Is \\$5 < $x$?\nthesis: |-\n  One: two.\n\n  Three.\ncreated: 2026-01-02\nupdated: 2026-01-02\n---\n\none\n\n> [!THOUGHT]\n> n\n\ntwo\n`;
  const source = arranged(old);
  assert.deepEqual([0, 1, 2, 3, 4].map((block) => readValue(source, { file, block })), [
    { kind: 'thought', value: 'Question: Is $5 < $x$?' }, { kind: 'thought', value: 'Thesis: One: two.\n\nThree.' }, { kind: 'thought', value: 'n' }, { kind: 'md', value: 'one' }, { kind: 'md', value: 'two' }]);
  assert.equal(publicBody(splitFile(source).body), 'one\n\ntwo');
  assert.doesNotMatch(source, /^(question|thesis)/m);
  assert.equal(arranged(source), source);
  for (const mine of [old, source]) assert.doesNotMatch(toPublish(mine), /question|thesis|Is \\|One: two|> n/i);
  assert.equal(arranged(doc('one', 'two')), doc('one', 'two'));
  assert.equal(arranged(head), head);
});

test('a note moves to the end of the text, and text to the end of the notes; others read only the text', () => {
  let source = insertBlock(insertBlock(doc('one'), { file, kind: 'thought', value: 'maybe $5?' }), { file, kind: 'thought', value: 'b' });
  assert.equal(publicBody(splitFile(source).body), 'one');
  source = saveValue(source, { file, block: 0, value: 'It is $5.', kind: 'md', original: 'maybe $5?' });
  assert.deepEqual(text(source), ['> [!THOUGHT]\n> b', 'one', 'It is \\$5.']);
  source = saveValue(source, { file, block: 1, value: 'one', kind: 'thought', original: 'one' });
  assert.deepEqual(text(source), ['> [!THOUGHT]\n> b', '> [!THOUGHT]\n> one', 'It is \\$5.']);
});

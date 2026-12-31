import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createActions } from '../src/editor/actions.mjs';
import { requests } from '../src/entries/actions.mjs';
import { insertBlock, moveBlock, readValue, saveValue, slugify } from '../src/entries/files.mjs';
import { parseBody, blocks, renderBlock, publicBody } from '../src/entries/markdown.mjs';
import { splitFile } from '../src/lib/content.mjs';

const file = 'writings/a.md';
const head = '---\ntitle: A\ncreated: 2026-01-02\nupdated: 2026-01-02\n---\n';
const doc = (...parts) => `${head}\n${parts.join('\n\n')}\n`;
const text = (source) => splitFile(source).body.trim().split('\n\n');
const show = (source) => blocks(parseBody(splitFile(source).body)).map((n) => renderBlock(n)).join('');
const memory = () => { let v; return { get: () => v, set: (x) => { v = JSON.parse(JSON.stringify(x)); } }; };
const store = (files = { 'writings.yaml': '[]\n' }) => ({ all: files, get: (f) => files[f], files: () => Object.keys(files), set(c) { for (const [f, t] of Object.entries(c)) if (t === null) delete files[f]; else files[f] = t; } });

test('every kind of block is read back as it was typed', () => {
  const typed = { md: 'It cost $5, then $10 <b> & 2 < 3, with $x^2$.', heading: 'A # heading', quote: 'One\n\nTwo $5', note: 'Mine\nsecond line', math: 'a = b\n+ c' };
  let source = head;
  Object.entries(typed).forEach(([kind, value], block) => { source = insertBlock(source, { file, block, kind, value }); });
  Object.entries(typed).forEach(([kind, value], block) => {
    assert.deepEqual(readValue(source, { file, block }), { kind, value });
    // Saving the same text again changes nothing.
    assert.equal(saveValue(source, { file, block, value, original: value }), source);
  });
  const html = show(source);
  assert.match(html, /It cost \$5, then \$10 &#x3C;b> &#x26; 2 &#x3C; 3/);
  assert.equal(html.match(/class="imath"/g).length, 1);
  assert.doesNotMatch(html, /\[!NOTE\]/);
});

test('HTML that is typed stays text', () => {
  const source = insertBlock(head, { file, block: 0, kind: 'md', value: '<script>alert(1)</script>\n\n[x](javascript:alert(1)) <img src=x onerror=alert(1)>' });
  assert.doesNotMatch(show(source), /<script|<img|javascript/);
  assert.doesNotMatch(show(`${head}\n<img src=x onerror=alert(1)>\n`), /<img/);
});

test('an empty line makes two paragraphs, an empty text removes the block', () => {
  let source = insertBlock(doc('one', 'two'), { file, block: 1, kind: 'md', value: 'x\n\ny' });
  assert.deepEqual(text(source), ['one', 'x', 'y', 'two']);
  source = saveValue(source, { file, block: 0, value: '' });
  assert.deepEqual(text(source), ['x', 'y', 'two']);
});

test('a paragraph takes its notes along, a note moves alone', () => {
  const source = doc('one', '> [!NOTE]\n> n', 'two', 'three');
  const down = moveBlock(source, { file, block: 0, by: 1 });
  assert.deepEqual(text(down.source), ['two', 'one', '> [!NOTE]\n> n', 'three']);
  assert.equal(down.block, 1);
  assert.deepEqual(text(moveBlock(source, { file, block: 1, by: 1 }).source), ['one', 'two', '> [!NOTE]\n> n', 'three']);
  assert.equal(moveBlock(source, { file, block: 3, by: 1 }).source, source);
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
  assert.throws(() => insertBlock(head, { file, block: 0, kind: 'math', value: '\\frac{1' }), /cannot read/);
  assert.throws(() => saveValue(head, { file, path: 'created', value: 'May' }), /year-month-day/);
  assert.equal(slugify('Élan & “Why?”'), 'elan-why');
});

test('subtitle, question and thesis: filled, read back, emptied', () => {
  let source = head;
  for (const [path, value] of [['subtitle', 'A: "b" $5'], ['question', 'Is $5 < $10?'], ['thesis', 'One: two.\n\nThree $x$.']]) {
    source = saveValue(source, { file, path, value, original: '' });
    assert.equal(readValue(source, { file, path }).value, value);
  }
  source = saveValue(source, { file, path: 'thesis', value: '' });
  assert.doesNotMatch(source, /thesis/);
  assert.equal(slugify('A < B: Can\'t "it"'), 'a-less-than-b-cant-it');
});

test('a thought becomes text, and text a thought again; others read only the text', () => {
  let source = insertBlock(doc('one'), { file, block: 1, kind: 'thought', value: 'maybe $5?' });
  assert.deepEqual(readValue(source, { file, block: 1 }), { kind: 'thought', value: 'maybe $5?' });
  assert.equal(publicBody(splitFile(source).body), 'one');
  source = saveValue(source, { file, block: 1, value: 'It is $5.', kind: 'md', original: 'maybe $5?' });
  assert.equal(publicBody(splitFile(source).body), 'one\n\nIt is \\$5.');
  source = saveValue(source, { file, block: 0, value: 'one', kind: 'thought', original: 'one' });
  assert.equal(publicBody(splitFile(source).body), 'It is \\$5.');
});

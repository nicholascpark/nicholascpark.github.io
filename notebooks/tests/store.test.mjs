import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openStore, joinLists } from '../src/editor/store.mjs';
import { repository } from '../src/editor/github.mjs';
import { createActions } from '../src/editor/actions.mjs';
import { NOTEBOOKS } from '../src/notebooks.mjs';
import { useStore } from '../src/lib/content.mjs';
import { combine, split, onlyPublic } from '../src/private.mjs';
import { newConcept } from '../src/academy/files.mjs';
import { state } from '../src/entries/published.mjs';
import { fakeGitHub } from './github.mjs';

const OPEN = 'me/site'; const HIDDEN = 'me/hidden'; const C = 'notebooks/content/';
const start = { [`${C}writings.yaml`]: '[]\n', [`${C}rl-projects.yaml`]: '[]\n', 'index.html': 'home' };
const box = () => { let v = null; return { get: () => v, set: (x) => { v = structuredClone(x); } }; };
async function open(github, { collection = 'writings', keep = box(), key = 'good' } = {}) {
  const states = [];
  const store = await openStore({
    collection, keep, wait: 1e6, changed: (s) => states.push(s),
    open: repository({ name: OPEN, folder: C, key, fetch: github.fetch }), hidden: repository({ name: HIDDEN, key, first: 'x', fetch: github.fetch }),
  });
  useStore(store);
  const actions = createActions(store, box(), NOTEBOOKS[collection].requests);
  return { store, actions, keep, states };
}
const published = (github) => Object.fromEntries(Object.entries(github.files(OPEN)).filter(([f]) => f.startsWith(C)).map(([f, t]) => [f.slice(C.length), t]));

test('nothing of an entry is public before it is published, and then only what is meant to be', async () => {
  const github = fakeGitHub({ [OPEN]: start, [HIDDEN]: null });
  const { store, actions } = await open(github);
  const { slug } = actions.add({ list: 'writings', value: 'Secret title' });
  const file = `writings/${slug}.md`;
  actions.insert({ file, block: 0, kind: 'thought', value: 'a half idea' });
  await store.sync();
  assert.equal(store.pending(), false);
  assert.deepEqual(github.files(OPEN), start);
  assert.equal(github.messages(OPEN).length, 1);
  assert.match(github.files(HIDDEN)[file], /half idea/);
  assert.match(github.files(HIDDEN)['writings.yaml'], /secret-title/);

  // Thoughts alone cannot be published. Text can, but writing it does not publish it.
  assert.throws(() => actions.publish({ file }), /no text to publish/);
  actions.insert({ file, block: 1, kind: 'md', value: 'Finished words.' });
  actions.save({ file, path: 'question', kind: 'md', value: 'My own question?' });
  actions.save({ file, path: 'thesis', kind: 'md', value: 'My own thesis.' });
  await store.sync();
  assert.deepEqual(github.files(OPEN), start);
  actions.publish({ file });
  await store.sync();
  assert.match(published(github)[file], /Finished words/);
  assert.doesNotMatch(JSON.stringify(published(github)), /half idea|THOUGHT|own (thesis|question)|question:|thesis:/);
  assert.match(github.files(HIDDEN)[file], /half idea[\s\S]*Finished words/);
  assert.deepEqual(github.messages(OPEN).slice(1), [`Edit ${file.slice(0, -3)}`]);
  assert.equal(github.files(OPEN)['index.html'], 'home');

  // Newer changes wait until they are published too.
  assert.equal(state(file), 'public');
  actions.insert({ file, block: 0, kind: 'thought', value: 'one more' });
  assert.equal(state(file), 'public');
  actions.save({ file, block: 2, value: 'Better words.' });
  assert.equal(state(file), 'changed');
  await store.sync();
  assert.equal(github.messages(OPEN).length, 2);
  assert.match(github.files(HIDDEN)[file], /Better words/);
  actions.publish({ file });
  assert.equal(state(file), 'public');
  await store.sync();
  assert.match(published(github)[file], /Better words/);

  // On another device everything is there again.
  const other = await open(github);
  assert.equal(other.store.get(file), store.get(file));

  // Taken back, it is private again. Undo publishes it again.
  other.actions.unpublish({ file });
  await other.store.sync();
  assert.deepEqual(published(github), { 'writings.yaml': '[]\n', 'rl-projects.yaml': '[]\n' });
  assert.match(github.files(HIDDEN)[file], /Better words/);
  other.actions.undo();
  await other.store.sync();
  assert.match(published(github)[file], /Better words/);
  await other.actions.remove({ file });
  await other.store.sync();
  assert.deepEqual(published(github), { 'writings.yaml': '[]\n', 'rl-projects.yaml': '[]\n' });
  assert.equal(github.files(HIDDEN)[file], undefined);
});

test('changes on another device are joined; the same text on both is a question', async () => {
  const entry = (t) => `---\ntitle: ${t}\ncreated: 2026-01-01\nupdated: 2026-01-01\n---\n\n${t}\n`;
  const github = fakeGitHub({ [OPEN]: { ...start, [`${C}writings.yaml`]: '- a\n- b\n', [`${C}writings/a.md`]: entry('A'), [`${C}writings/b.md`]: entry('B') }, [HIDDEN]: {} });
  const here = await open(github); const there = await open(github);
  there.actions.save({ file: 'writings/a.md', block: 0, value: 'A there' });
  there.actions.add({ list: 'writings', value: 'New there' });
  await there.store.sync();
  useStore(here.store);
  here.actions.save({ file: 'writings/b.md', block: 0, value: 'B here' });
  here.actions.move({ file: 'writings/b.md', by: -1 });
  await here.store.sync();
  assert.equal(here.store.conflict().length, 0);
  assert.match(github.files(HIDDEN)['writings/a.md'], /A there/);
  assert.match(github.files(HIDDEN)['writings/b.md'], /B here/);
  assert.match(github.files(OPEN)[`${C}writings/a.md`], /A\n$/);
  assert.equal(here.store.get('writings.yaml').replace(/\s/g, ''), '-new-there-b-a');

  assert.equal(await there.store.refresh(), true);
  useStore(there.store);
  there.actions.save({ file: 'writings/a.md', block: 0, value: 'A again there' });
  await there.store.sync();
  here.actions.save({ file: 'writings/a.md', block: 0, value: 'A again here', original: 'A there' });
  await here.store.sync();
  assert.deepEqual(here.store.conflict().map((c) => c.file), ['writings/a.md']);
  assert.match(github.files(HIDDEN)['writings/a.md'], /A again there/);
  await here.store.resolve(true);
  assert.match(github.files(HIDDEN)['writings/a.md'], /A again here/);
  assert.equal(here.store.pending(), false);
});

test('a branch that moves while saving is no problem; without a connection the change waits', async () => {
  const github = fakeGitHub({ [OPEN]: start, [HIDDEN]: {} });
  const { store, actions, keep, states } = await open(github);
  const { slug } = actions.add({ list: 'writings', value: 'T' });
  actions.insert({ file: `writings/${slug}.md`, block: 0, kind: 'md', value: 'words' });
  actions.publish({ file: `writings/${slug}.md` });
  github.fail = () => [0];
  await store.sync();
  assert.match(store.trouble().message, /no connection/);
  assert.equal(keep.get().length, 3);
  store.stop();
  // The tab was closed. Later, in a new one:
  github.fail = null;
  const next = await open(github, { keep });
  let once = true;
  github.fail = (method, name) => { if (method === 'PATCH' && name === OPEN && once) { once = false; github.change(OPEN, { 'index.html': 'new home' }); } };
  await next.store.sync();
  assert.equal(next.store.pending(), false);
  assert.equal(keep.get(), null);
  assert.equal(github.files(OPEN)['index.html'], 'new home');
  assert.match(github.files(OPEN)[`${C}writings/${slug}.md`], /words/);
  assert.ok(states.some((s) => s.trouble));
});

test('a wrong key opens nothing', async () => {
  const github = fakeGitHub({ [OPEN]: start, [HIDDEN]: {} });
  await assert.rejects(open(github, { key: 'bad' }), /does not accept/);
});

test('two orders of the list become one', () => {
  const list = (...s) => (s.length ? s.map((x) => `- ${x}\n`).join('') : '[]\n');
  assert.equal(joinLists(list('a', 'b', 'c'), list('b', 'a', 'c', 'mine'), list('a', 'b', 'theirs')), list('b', 'a', 'theirs', 'mine'));
  assert.equal(joinLists(list('a'), list(), list('a')), list());
});

test('RL Academy: the public files stay as they are; a new concept and thoughts are hidden until the first formula', async () => {
  // Its own small notebook, so that changes to the real one cannot stop a build.
  const files = new Map(Object.entries({
    'rl-academy/map.yaml': '# The map\n- id: one\n  name: One\n  x: 0\n  from: []\n- id: two\n  name: Two\n  x: 1\n  from:\n    - one\n',
    'rl-academy/symbols.yaml': '- id: a\n  tex: a\n  name: a number\n',
    'rl-academy/site.yaml': 'voices:\n  me: Me\n',
    'rl-academy/concepts/one.mdx': newConcept('a = 1', '2026-01-01'),
  }));
  assert.deepEqual(split('rl-academy', files, files), { open: files, hidden: new Map() });
  assert.deepEqual(onlyPublic(files), files);
  assert.deepEqual(combine('rl-academy', files, new Map()), files);
  const github = fakeGitHub({ [OPEN]: Object.fromEntries([...files].map(([f, t]) => [C + f, t])), [HIDDEN]: {} });
  const { store, actions } = await open(github, { collection: 'rl-academy' });
  actions.add({ file: 'rl-academy/map.yaml', list: '@concept', step: 'one', value: 'Hidden concept' });
  actions.add({ file: 'rl-academy/thoughts.yaml', list: '@thought', step: 'one', value: 'is this right?' });
  await store.sync();
  assert.equal(store.pending(), false);
  assert.equal(github.messages(OPEN).length, 1);
  assert.match(github.files(HIDDEN)['rl-academy/map.yaml'], /hidden-concept/);
  assert.match(github.files(HIDDEN)['rl-academy/thoughts.yaml'], /is this right/);
  // A public change while it is hidden.
  actions.save({ file: 'rl-academy/map.yaml', path: '0.name', value: 'Renamed' });
  await store.sync();
  assert.match(github.files(OPEN)[`${C}rl-academy/map.yaml`], /Renamed/);
  assert.doesNotMatch(github.files(OPEN)[`${C}rl-academy/map.yaml`], /hidden|private/i);
  const other = await open(github, { collection: 'rl-academy' });
  assert.equal(other.store.get('rl-academy/map.yaml'), store.get('rl-academy/map.yaml'));
  other.actions.add({ file: 'rl-academy/map.yaml', list: '@write', step: 'hidden-concept', value: 'a = b' });
  await other.store.sync();
  assert.match(github.files(OPEN)[`${C}rl-academy/map.yaml`], /hidden-concept/);
  assert.ok(github.files(OPEN)[`${C}rl-academy/concepts/hidden-concept.mdx`]);
  assert.deepEqual(Object.keys(github.files(HIDDEN)), ['rl-academy/thoughts.yaml']);
});

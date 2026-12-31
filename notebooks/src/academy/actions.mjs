import { isSeq, parse } from 'yaml';
import { renderMath } from '../lib/math.mjs';
import { EditError, fail, keys, openYaml } from '../lib/yaml.mjs';
import { renderText, renderExact } from './markdown.mjs';
import { map, symbols, MAP, THOUGHTS, conceptFile } from './content.mjs';
import { graph } from './graph.mjs';
import { readValue, saveValue, addEntry, removeEntry, moveEntry, moveStep, newConcept } from './files.mjs';

export const requests = ({ store, read, change, today }) => {
  // Saved edits also set the date of the concept.
  const dated = (file, text) => (file.endsWith('.mdx') ? text.replace(/^updated: .*$/m, `updated: ${today()}`) : text);
  const thoughts = () => store.get(THOUGHTS) ?? '{}\n';
  const get = (file) => (file === THOUGHTS ? thoughts() : read(file));
  const save = (file, text, page) => { if (text !== get(file)) change({ [file]: dated(file, text) }, page); };

  /** thoughts.yaml with a list of thoughts for one concept changed by fn */
  const think = (id, fn) => {
    const all = parse(thoughts()) ?? {};
    all[id] = fn(all[id] ?? []);
    if (!all[id].length) delete all[id];
    const { doc, close } = openYaml(THOUGHTS, '{}\n');
    doc.contents = doc.createNode(all);
    return close();
  };

  return {
    source: (q) => readValue(get(q.file), q),
    preview: (q) => {
      if (q.kind === 'math') return { html: renderMath(q.value, { symbols: symbols(), display: true, strict: true }) };
      return { html: q.kind === 'md' ? renderText(q.value, symbols()) : renderExact(q.value) };
    },
    save: (q) => { save(q.file, saveValue(get(q.file), q), q.page); return {}; },
    add: (q) => {
      const text = String(q.value).trim();
      if (!text) fail('There is nothing to add yet.');
      if (q.list === '@thought') change({ [THOUGHTS]: think(q.step, (l) => [...l, text]) }, q.page);
      else if (q.list === '@write') {
        const entry = map().find((m) => m.id === q.step) ?? fail('This concept is no longer on the map.');
        if (store.get(conceptFile(q.step))) fail('This concept already has a file. Reload the page.');
        const files = { [conceptFile(q.step)]: newConcept(q.value, today()) };
        // With a derivation it is no longer only for me.
        if (entry.private) files[MAP] = removeEntry(read(MAP), { file: MAP, item: `${entry.index}.private` });
        change(files, q.page);
      } else save(q.file, addEntry(read(q.file), q, { today: today(), entries: map() }).source, q.page);
      return {};
    },
    remove: (q) => {
      if (q.file === MAP && /^\d+$/.test(q.item)) {
        const node = graph().nodes[q.item];
        if (node.page || node.children.length || node.questions.length) throw new EditError(`${node.name} is in use, so it stays on the map.`);
        change({ [MAP]: removeEntry(read(MAP), q), ...(store.get(THOUGHTS) ? { [THOUGHTS]: think(node.id, () => []) } : {}) }, q.page);
      } else if (q.file === THOUGHTS) {
        const [id, i] = q.item.split('.');
        change({ [THOUGHTS]: think(id, (l) => l.filter((t, n) => n !== Number(i))) }, q.page);
      } else save(q.file, removeEntry(read(q.file), q), q.page);
      return {};
    },
    move: (q) => {
      if (q.step) { save(q.file, moveStep(read(q.file), q), q.page); return { find: `.step[data-stepid="${CSS.escape(q.step)}"] [data-kind="math"]` }; }
      const path = keys(q.item);
      const list = openYaml(q.file, get(q.file)).doc.getIn(path.slice(0, -1), true);
      const to = path.at(-1) + q.by;
      if (!isSeq(list) || to < 0 || to >= list.items.length) return { find: `[data-item="${q.item}"][data-file="${q.file}"]` };
      save(q.file, moveEntry(get(q.file), q), q.page);
      return { find: `[data-item="${[...path.slice(0, -1), to].join('.')}"][data-file="${q.file}"]` };
    },
    /** A thought becomes one of my words on the page, or my words a thought again. */
    turn: ({ file, item, value, page }) => {
      const text = String(value).trim();
      if (!text) fail('There is nothing to save.');
      if (file === THOUGHTS) {
        const [id, i] = item.split('.');
        const page_ = conceptFile(id);
        if (!store.get(page_)) fail('This concept has no derivation yet, so others cannot see it. Write its first formula first.');
        change({
          [THOUGHTS]: think(id, (l) => l.filter((t, n) => n !== Number(i))),
          [page_]: dated(page_, addEntry(read(page_), { file: page_, list: 'words', value: text }, { today: today() }).source),
        }, page);
      } else {
        const id = file.replace(/^.*\/|\.mdx$/g, '');
        change({ [THOUGHTS]: think(id, (l) => [...l, text]), [file]: dated(file, removeEntry(read(file), { file, item })) }, page);
      }
      return {};
    },
  };
};

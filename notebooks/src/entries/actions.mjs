import { renderMath } from '../lib/math.mjs';
import { EditError, unique } from '../lib/yaml.mjs';
import { renderText, escapeHtml } from './markdown.mjs';
import { PUBLISHED, checkReady } from './published.mjs';
import { readValue, saveValue, insertBlock, moveBlock, newEntry, changeList, slugify, arranged, ownLines } from './files.mjs';

const listOf = (file) => `${file.split('/')[0]}.yaml`;
const slugOf = (file) => file.split('/')[1].replace(/\.md$/, '');

export const requests = ({ store, read, change, today }) => {
  const now = (file) => arranged(read(file));
  const dated = (text) => text.replace(/^updated: .*$/m, `updated: ${today()}`);
  const save = (file, text, page) => { if (text !== now(file)) change({ [file]: dated(text) }, page); };
  return {
    source: (q) => readValue(now(q.file), q),
    preview: ({ kind, value }) => ({ html: kind === 'math' ? renderMath(value, { display: true, strict: true }) : kind === 'text' ? escapeHtml(value) : renderText(ownLines(value)) }),
    save: (q) => { save(q.file, saveValue(now(q.file), q), q.page); return {}; },
    insert: (q) => { save(q.file, insertBlock(now(q.file), q), q.page); return {}; },
    move: (q) => {
      if (q.block === undefined) {
        change({ [listOf(q.file)]: changeList(store.get(listOf(q.file)), { move: slugOf(q.file), by: q.by }) }, q.page);
        return { find: `[data-file="${q.file}"][data-path="title"]` };
      }
      const { source, block } = moveBlock(now(q.file), q);
      save(q.file, source, q.page);
      return { find: `[data-block="${block}"]` };
    },
    add: ({ list: collection, value, page }) => {
      if (!String(value).trim()) throw new EditError('There is nothing to add yet.');
      const taken = store.files().filter((f) => f.startsWith(`${collection}/`)).map(slugOf);
      const slug = unique(slugify(value) || 'entry', taken);
      const list = `${collection}.yaml`;
      change({ [`${collection}/${slug}.md`]: newEntry(value, today()), [list]: changeList(store.get(list), { add: slug }) }, page);
      return { slug };
    },
    remove: ({ file, page }) => {
      change({ [file]: null, ...(store.get(PUBLISHED + file) ? { [PUBLISHED + file]: null } : {}), [listOf(file)]: changeList(store.get(listOf(file)), { remove: slugOf(file) }) }, page);
      return {};
    },
    publish: ({ file, page }) => { change({ [PUBLISHED + file]: checkReady(read(file)) }, page); return {}; },
    unpublish: ({ file, page }) => { change({ [PUBLISHED + file]: null }, page); return {}; },
  };
};

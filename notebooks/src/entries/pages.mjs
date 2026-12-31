// Draws every page as HTML. The build and the editor use the same functions,
// so a page looks the same while it is edited and after it is published.
import { site, formatDate } from '../lib/content.mjs';
import { entries, entry, FIELDS, RICH } from './content.mjs';
import { parseBody, blocks, blockKind, renderBlock, renderText, escapeHtml, plainText, publicBody } from './markdown.mjs';

export const KINDS = ['thought', 'paragraph', 'heading', 'quote', 'formula', 'note'];
const esc = escapeHtml;
const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');

/** A piece of text from a content file that can be edited on the page. */
const E = ({ file, path, kind = 'text', value, edit, item, empty, as = 'span' }) =>
  `<${as}${edit ? attrs({ 'data-file': file, 'data-path': path, 'data-kind': kind, 'data-item': item, 'data-empty': empty }) : ''}>${kind === 'date' ? formatDate(value) : kind === 'md' ? renderText(value ?? '') : esc(value)}</${as}>`;

/** "+" between two blocks. It opens into the list of what can be put there. */
const insertAt = (file, block, open = false) => `<div class="insert${open ? ' open' : ''}" data-file="${esc(file)}" data-insert="${block}">${
  open ? kindButtons() : `<button type="button" class="plus" aria-label="${esc(site().controls.insert)}"></button>`}</div>`;
export const kindButtons = () => KINDS.map((k) => `<button type="button" class="add" data-new="${k}">${esc(site().blocks[k])}</button>`).join('');

/** Others see an entry once it has text. Thoughts alone are only for me. */
const isPublic = (e) => publicBody(e.body).trim() !== '';
const visible = (collection, all) => entries(collection).filter((e) => all || isPublic(e));

function listPage(collection, { base, edit, mine }) {
  const s = site();
  const add = edit ? `<button type="button" class="add" data-add="${collection}" data-file="${collection}.yaml">${esc(s.controls.entry)}</button>` : '';
  return `<article class="entries"><h1>${esc(s.collections[collection])}</h1>${add}<ul class="list">${visible(collection, edit || mine).map((e) => `
    <li><a class="node written" href="${base}/${e.slug}/" data-entry="${e.slug}"><span class="name">${E({ file: e.file, path: 'title', value: e.title, edit, item: e.slug })}</span></a>${e.subtitle ? `
      <span class="subtitle">${esc(e.subtitle)}</span>` : ''}
      <span class="uses">${formatDate(e.created)}${isPublic(e) ? '' : `, ${esc(s.controls.onlyMe)}`}</span></li>`).join('')}</ul></article>`;
}

function entryPage(collection, slug, { edit, mine }) {
  const e = entry(collection, slug);
  if (!e) return null;
  // Signed in, I see an unfinished entry whole. A finished one is shown as others read it, until I edit it.
  const whole = edit || (mine && !isPublic(e));
  // Notes stand in the margin, beside the block they follow.
  const rows = [];
  blocks(parseBody(whole ? e.body : publicBody(e.body))).forEach((node, i) => {
    const kind = blockKind(node);
    const html = renderBlock(node, edit ? { 'data-block': String(i), 'data-kind': kind } : {});
    if (kind !== 'note' || !rows.length) rows.push({ main: '', notes: [], kind });
    const row = rows.at(-1);
    if (kind === 'note') row.notes.push(html.replace('<blockquote', '<blockquote class="words by-me"')); else row.main = html;
    row.end = i + 1;
  });
  const s = site();
  const shown = FIELDS[collection].filter((f) => edit || e[f]);
  const opening = shown.length ? `<div class="opening">${shown.map((f) => `
      <section class="${f}${e[f] ? '' : ' edit-only'}">${e[f] ? `<p class="label">${esc(s.fields[f])}</p>` : ''}${E({ file: e.file, path: f, kind: RICH.has(f) ? 'md' : 'text', value: e[f], edit, empty: s.fields[f], as: 'div' })}</section>`).join('')}</div>` : '';
  return `<article class="entry" data-file="${esc(e.file)}"><header>
      <h1>${E({ file: e.file, path: 'title', value: e.title, edit })}</h1>
      ${edit || e.subtitle ? `<p class="subtitle">${E({ file: e.file, path: 'subtitle', value: e.subtitle, edit, empty: s.fields.subtitle })}</p>` : ''}
      <p class="label">${E({ file: e.file, path: 'created', kind: 'date', value: e.created, edit })}</p>
    </header>${opening}<div class="prose">${rows.map((r, i) => `
      ${edit ? insertAt(e.file, i ? rows[i - 1].end : 0) : ''}<div class="row ${r.kind}"><div class="block">${r.main}</div>${r.notes.length ? `<div class="margin">${r.notes.join('')}</div>` : ''}</div>`).join('')}
      ${edit ? insertAt(e.file, rows.at(-1)?.end ?? 0, true) : ''}
    </div></article>`;
}

export const render = ({ collection, slug }, options) => (slug ? entryPage(collection, slug, options) : listPage(collection, options));
export const mainClass = () => '';
/** The addresses of all pages others can read. */
export const slugs = (collection) => visible(collection).map((e) => e.slug);
export const title = ({ collection, slug }) => slug && entry(collection, slug)?.title;

export const description = ({ collection, slug }) => slug && entry(collection, slug)?.subtitle;

export const searchIndex = ({ collection, edit }) => visible(collection, edit).map((e) => ({
  type: 'entry', to: `${e.slug}/`, name: e.title, find: e.title,
  text: [e.subtitle, ...FIELDS[collection].map((f) => plainText(e[f] ?? '')), plainText(edit ? e.body : publicBody(e.body))].filter(Boolean).join(' '),
}));

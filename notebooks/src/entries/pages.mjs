// Draws every page as HTML. The build and the editor use the same functions,
// so a page looks the same while it is edited and after it is published.
import { site, formatDate } from '../lib/content.mjs';
import { entries, entry } from './content.mjs';
import { state } from './published.mjs';
import { parseBody, blocks, blockKind, renderBlock, renderText, escapeHtml, plainText, publicBody } from './markdown.mjs';

const esc = escapeHtml;
const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');

/** A piece of text from a content file that can be edited on the page. */
const E = ({ file, path, kind = 'text', value, edit, item, as = 'span' }) =>
  `<${as}${edit ? attrs({ 'data-file': file, 'data-path': path, 'data-kind': kind, 'data-item': item }) : ''}>${kind === 'date' ? formatDate(value) : kind === 'md' ? renderText(value ?? '') : esc(value)}</${as}>`;

/** Where to type: at the end of the text (md), and at the end of the notes (thought). */
const field = (kind, words) => `<div class="write" role="button" tabindex="0" data-write="${kind}">${esc(words)}</div>`;

/** Signed in: whether an entry is published, in words. */
const standing = (e) => { const c = site().controls; return { private: c.notPublic, public: c.isPublic, changed: c.changed }[state(e.file)]; };

function listPage(collection, { base, edit, mine }) {
  const s = site();
  const add = edit ? `<button type="button" class="add" data-add="${collection}" data-file="${collection}.yaml">${esc(s.controls.entry)}</button>` : '';
  return `<article class="entries"><h1>${esc(s.collections[collection])}</h1>${add}<ul class="list">${entries(collection).map((e) => `
    <li><a class="node written" href="${base}/${e.slug}/" data-entry="${e.slug}"><span class="name">${E({ file: e.file, path: 'title', value: e.title, edit, item: e.slug })}</span></a>${e.subtitle ? `
      <span class="subtitle">${esc(e.subtitle)}</span>` : ''}
      <span class="uses">${formatDate(e.created)}${mine ? `, ${esc(standing(e))}` : ''}</span></li>`).join('')}</ul></article>`;
}

function entryPage(collection, slug, { edit, mine }) {
  const e = entry(collection, slug);
  if (!e) return null;
  const s = site().entry;
  const text = []; const notes = [];
  blocks(parseBody(mine ? e.body : publicBody(e.body))).forEach((node, i) => {
    const kind = blockKind(node);
    (kind === 'thought' ? notes : text).push(`<div class="row ${kind}">${renderBlock(node, edit ? { 'data-block': String(i), 'data-kind': kind } : {})}</div>`);
  });
  return `<article class="entry${mine ? ' mine' : ''}" data-file="${esc(e.file)}">${mine ? standingLine(e) : ''}<header>
      <h1>${E({ file: e.file, path: 'title', value: e.title, edit })}</h1>
      ${e.subtitle ? `<p class="subtitle">${E({ file: e.file, path: 'subtitle', value: e.subtitle, edit })}</p>` : ''}
      <p class="label">${E({ file: e.file, path: 'created', kind: 'date', value: e.created, edit })}</p>
    </header><div class="prose">${text.join('\n')}${edit || (mine && !text.length) ? field('md', s.write) : ''}</div>${edit || notes.length ? `
    <aside class="prose private"><p class="label">${esc(s.notes)}</p>${notes.join('\n')}${edit ? field('thought', s.note) : ''}</aside>` : ''}</article>`;
}

/** Whether this is published, and the button for it. */
function standingLine(e) {
  const c = site().controls;
  const now = state(e.file);
  const button = (does, text) => `<button type="button" class="button" data-act="${does}" data-of="${esc(e.file)}">${esc(text)}</button>`;
  const said = standing(e);
  return `<p class="label status"><span class="standing">${esc(said[0].toUpperCase() + said.slice(1))}</span>${now === 'public' ? '' : button('publish', now === 'changed' ? c.publishChanges : c.publish)}${now === 'private' ? '' : button('unpublish', c.unpublish)}</p>`;
}

export const render = ({ collection, slug }, options) => (slug ? entryPage(collection, slug, options) : listPage(collection, options));
export const mainClass = () => '';
/** The addresses of all pages others can read. */
export const slugs = (collection) => entries(collection).map((e) => e.slug);
export const title = ({ collection, slug }) => slug && entry(collection, slug)?.title;

export const description = ({ collection, slug }) => slug && entry(collection, slug)?.subtitle;

export const searchIndex = ({ collection, mine }) => entries(collection).map((e) => ({
  type: 'entry', to: `${e.slug}/`, name: e.title, find: e.title,
  text: [e.subtitle, plainText(mine ? e.body : publicBody(e.body))].filter(Boolean).join(' '),
}));

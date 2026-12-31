// The three notebooks. Each has its own pages and its own way to change its files;
// the frame around them, the look and the editor are the same.
import { site } from './lib/content.mjs';
import { escapeHtml as esc } from './entries/markdown.mjs';
import * as entries from './entries/pages.mjs';
import * as academy from './academy/pages.mjs';
import { requests as entryRequests } from './entries/actions.mjs';
import { requests as academyRequests } from './academy/actions.mjs';

const writing = { ...entries, requests: entryRequests };
export const NOTEBOOKS = { 'rl-academy': { ...academy, requests: academyRequests }, writings: writing, 'rl-projects': writing };

/** options: base (address of the notebook), edit, mine (I am signed in, so what is only for me is there too) */
export const renderMain = (page, options) => NOTEBOOKS[page.collection].render(page, options);
export const mainClass = (page) => NOTEBOOKS[page.collection].mainClass(page);
/** The addresses of the pages others can read, without the list itself. */
export const slugs = (collection) => NOTEBOOKS[collection].slugs(collection);
export const searchIndex = (collection, edit) => NOTEBOOKS[collection].searchIndex({ collection, edit });

export const pageTitle = (page) => {
  const name = site().collections[page.collection];
  const title = NOTEBOOKS[page.collection].title(page);
  return title ? `${title} · ${name}` : `${name} · ${site().home}`;
};

/** For search engines and link previews: what is written under the title. */
export const description = (page) => NOTEBOOKS[page.collection].description?.(page);

export function renderNav({ collection, slug }, { base, homeUrl = '/' }) {
  const s = site();
  const c = s.controls;
  const name = s.collections[collection];
  return `<a class="skip" href="#main">Skip to the text</a>
    <nav class="nav${name.length > 16 ? ' long' : ''}" aria-label="Main">
      <a href="${homeUrl}">${esc(s.home)}</a>
      <a href="${base}/" data-list${slug ? '' : ' aria-current="page"'}>${esc(name)}</a>
      <div class="search" role="search">
        <input type="search" id="search" placeholder="${esc(c.search)}" aria-label="${esc(c.search)}" title="${esc(c.search)} ( / )" autocomplete="off" spellcheck="false" data-none="${esc(c.noResults)}">
        <ul hidden></ul>
      </div>
      <div class="tools">
        <button type="button" class="button" data-edit-toggle aria-pressed="false" title="( e )">${esc(c.edit)}</button>
        <button type="button" class="button" data-theme-toggle data-light="${esc(c.light)}" data-dark="${esc(c.dark)}">${esc(c.light)}</button>
      </div>
    </nav>`;
}

/** The two lines at the bottom: what a symbol means, and the state of editing. */
export const renderFoot = () => {
  const c = site().controls;
  return `<p class="readout" aria-live="polite"></p>
    <div class="editbar" role="status"><span class="message"></span><button type="button" class="button" data-undo hidden>${esc(c.undo)}</button><button type="button" class="button edit-only" data-edit-toggle>${esc(c.done)}</button></div>`;
};

// Signing in, and starting the editor. The key is kept for this tab only, and is sent to GitHub only.
import siteYaml from '../../content/site.yaml';
import { site, useStore } from '../lib/content.mjs';
import { escapeHtml as esc } from '../entries/markdown.mjs';
import { repository } from './github.mjs';
import { openStore } from './store.mjs';
import { startEditor } from './client.js';
import { OWNER, PUBLIC, PRIVATE, FOLDER } from '../where.mjs';

const KEY = 'notebook-key';
const { base } = document.documentElement.dataset;
const collection = base.slice(1);
const $ = (s, el = document) => el.querySelector(s);

/** JSON in this tab, or in this browser. */
const box = (storage) => ({
  get(name) { try { return JSON.parse(storage().getItem(name)) ?? undefined; } catch { return undefined; } },
  set(name, value) { try { if (value === null || value === undefined) storage().removeItem(name); else storage().setItem(name, JSON.stringify(value)); return true; } catch { return false; } },
});
const tab = box(() => sessionStorage);
const browser = box(() => localStorage);

useStore({ get: (f) => (f === 'site.yaml' ? siteYaml : undefined), files: () => [] });
const t = site();
const labels = t.controls;
const bar = $('.editbar');
const say = (text) => { $('.message', bar).textContent = text; bar.classList.toggle('has-notice', Boolean(text)); };

const TOKEN_PAGE = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({ name: 'Notebooks', target_name: OWNER, contents: 'write', expires_in: '90' })}`;

let form = null;
function askKey(problem = '') {
  say('');
  form?.remove();
  form = document.createElement('form');
  form.className = 'sign-in';
  form.innerHTML = `<label>${esc(t.signIn.name)}<input name="username" autocomplete="username" value="${esc(OWNER)}" readonly></label>
    <label>${esc(t.signIn.key)}<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="error" role="alert"></p>
    <button class="button">${esc(t.signIn.enter)}</button><button type="button" class="button" data-cancel>${esc(labels.cancel)}</button>
    <p><a href="${esc(TOKEN_PAGE)}" target="_blank" rel="noopener noreferrer">${esc(t.signIn.make)}</a> ${esc(t.signIn.how)} ${esc(t.signIn.kept)}</p>`;
  const error = $('.error', form);
  error.textContent = problem;
  $('main').prepend(form);
  const field = $('[type=password]', form);
  field.focus();
  $('[data-cancel]', form).addEventListener('click', () => { form.remove(); form = null; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = field.value.trim();
    error.textContent = labels.opening;
    try { await open(key); } catch (err) { error.textContent = err.message; field.select(); return; }
    tab.set(KEY, key);
    form.remove(); form = null;
    launch(true);
  });
  scrollTo(0, 0);
}

let store = null;
let editor = null;
async function open(key) {
  store = await openStore({
    collection, texts: { 'site.yaml': siteYaml },
    open: repository({ name: PUBLIC, folder: FOLDER, key }),
    hidden: repository({ name: PRIVATE, key, first: 'Unfinished text of the notebooks. The website writes it.\n' }),
    keep: { get: () => browser.get(`notebook-unsaved:${collection}`), set: (v) => browser.set(`notebook-unsaved:${collection}`, v) },
    changed: (state) => editor?.stored(state),
  });
}

/* The address of a page, and back */
const here = () => {
  const wanted = new URLSearchParams(location.search).get('open');
  return { collection, slug: wanted ?? (location.pathname.slice(base.length + 1).replace(/\/$/, '') || undefined) };
};
const address = ({ slug }) => {
  const to = `${base}/${slug ? `${slug}/` : ''}`;
  if (location.pathname !== to) history.pushState(null, '', to);
};

function launch(edit) {
  // Whether I am editing holds for all notebooks in this tab; the rest belongs to one.
  const place = (name) => (name === 'editing' ? 'notebook-editing' : `notebook-${name}:${collection}`);
  const memory = {
    get: (name) => (name === 'draft' ? browser : tab).get(place(name)),
    set: (name, value) => (name === 'draft' ? browser : tab).set(place(name), value),
  };
  browser.set('notebook-owner', true);
  window.notebook.editor = true;
  const page = here();
  if (new URLSearchParams(location.search).has('open')) history.replaceState(null, '', `${base}/${page.slug}/`);
  editor = startEditor({ store, memory, page, base, address, signIn: () => { tab.set(KEY, null); location.reload(); } });
  say('');
  addEventListener('popstate', () => editor.leave().then((ok) => { if (ok) editor.go(here()); }));
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.sync(); else editor.look(); });
  addEventListener('online', () => store.sync());
  const draft = memory.get('draft');
  editor.setEditing(edit || Boolean(draft) || memory.get('editing') === 1).then(() => { if (draft) editor.restore(); });
}

let starting = false;
let wish = false;
/** asked: the reader pressed Edit. Otherwise this tab was signed in already. */
export async function begin(asked) {
  wish ||= asked;
  if (editor || starting) return;
  if (form) { $('[type=password]', form).focus(); return; }
  const key = tab.get(KEY);
  if (!key) { if (asked) askKey(); return; }
  starting = true;
  say(labels.opening);
  try { await open(key); launch(wish); } catch (e) {
    if (e.status === 401 || e.status === 404) { tab.set(KEY, null); askKey(e.message); } else say(e.message);
  } finally { starting = false; }
}

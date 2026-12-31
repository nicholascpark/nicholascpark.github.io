// Theme, search, symbols, and the lines on the map. Every visitor loads this; the editor is separate.
const root = document.documentElement;
const base = root.dataset.base;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } },
};
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/* Theme: the same choice as on the rest of the site */
const paintTheme = () => $$('[data-theme-toggle]').forEach((b) => { b.textContent = root.dataset.theme === 'dark' ? b.dataset.light : b.dataset.dark; });
paintTheme();
new MutationObserver(paintTheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-theme-toggle]')) return;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  store.set('theme', root.dataset.theme);
});

/* The line at the bottom: what a symbol means, or the formula a reason cites */
const readout = $('.readout');
let current = null;
let pinned = false;
function show(id) {
  if (id === current) return;
  current = id;
  $$('[data-sym].on').forEach((el) => el.classList.remove('on'));
  readout.replaceChildren();
  if (!id) return;
  $$(`[data-sym="${CSS.escape(id)}"]`).forEach((el) => el.classList.add('on'));
  const row = $(`[data-def="${CSS.escape(id)}"]`);
  if (!row) return;
  const [tex, what] = ['.tex', '.what'].map((s) => $(s, row)?.innerHTML ?? '');
  const value = $('.value', row)?.innerHTML;
  readout.innerHTML = `${tex} &ensp;${what}${value ? ` &ensp;<b>${value}</b>` : ''}`.replace(/ (tabindex|role|data-(file|path|kind|item|empty))="[^"]*"/g, '');
  $$('.on', readout).forEach((el) => el.classList.remove('on'));
}
function resetSymbols() { current = null; pinned = false; readout.replaceChildren(); }
const editing = () => root.classList.contains('editing');
const symbolAt = (t) => (!t.closest || t.closest('.readout, .search') ? null : t.closest('[data-sym]')?.dataset.sym ?? null);
const peek = (t) => { const f = $('template', t.closest?.('.ref') ?? document.createElement('i')); if (f) readout.innerHTML = f.innerHTML; return Boolean(f); };
document.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch' || editing() || pinned) return;
  show(symbolAt(e.target));
  if (!current && !peek(e.target)) readout.replaceChildren();
});
document.addEventListener('click', (e) => {
  if (editing()) return;
  const id = symbolAt(e.target);
  if (id && !e.target.closest('a')) { pinned = !(pinned && current === id); show(id); if (!pinned && matchMedia('(hover: none)').matches) show(null); }
  else if (!e.target.closest('.readout')) { pinned = false; show(null); }
});
document.addEventListener('focusin', (e) => {
  if (editing() || !e.target.matches(':focus-visible') || peek(e.target) || !e.target.matches('[data-sym]')) return;
  pinned = false;
  show(e.target.dataset.sym);
});
document.addEventListener('focusout', (e) => { if (e.target.matches('.ref')) readout.replaceChildren(); else if (e.target.matches('[data-sym]') && !pinned) show(null); });

/* Search */
const input = $('#search');
const list = $('.search ul');
let index = null;
let load = () => fetch(`${base}/search.json`).then((r) => r.json());
const GREEK = { α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', θ: 'theta', λ: 'lambda', μ: 'mu', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', φ: 'phi' };
const normal = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[α-ω]/g, (c) => GREEK[c] ?? c).replace(/\\mathbb|[\\{}\s]/g, '');
async function search() {
  const q = normal(input.value);
  if (!q) { list.hidden = true; return; }
  index ??= await load();
  const typed = input.value.trim().toLowerCase();
  const scored = index.map((e) => {
    const words = e.find.split(' ').map(normal);
    const at = e.text ? e.text.toLowerCase().indexOf(typed) : -1;
    const score = words.includes(q) ? 3 : words.some((w) => w.startsWith(q)) ? 2 : (q.length > 1 && normal(e.find).includes(q)) || at >= 0 ? 1 : 0;
    // In the text of an entry: the words around the place.
    return { e, score, where: at >= 0 ? `${at > 30 ? '…' : ''}${e.text.slice(Math.max(0, at - 30), at + 60)}` : e.where };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score).slice(0, 9);
  list.replaceChildren(...(scored.length ? scored.map(({ e, where }) => {
    const a = document.createElement('a');
    a.href = `${base}/${e.to}`;
    const name = Object.assign(document.createElement('span'), { className: 'found', textContent: e.name });
    a.append(name);
    if (e.html) { const f = document.createElement('span'); f.innerHTML = e.html; if (e.type === 'symbol') a.prepend(f, '  '); else a.append('  ', f); }
    if (where) a.append(Object.assign(document.createElement('span'), { className: 'where', textContent: `  ${where}` }));
    const li = document.createElement('li');
    li.append(a);
    return li;
  }) : [Object.assign(document.createElement('li'), { className: 'muted', textContent: input.dataset.none })]));
  list.hidden = false;
}
input.addEventListener('input', search);
input.addEventListener('focus', search);
document.addEventListener('click', (e) => { if (!e.target.closest('.search') || e.target.closest('.search a')) list.hidden = true; });
$('.search').addEventListener('keydown', (e) => {
  const links = $$('a', list);
  const at = links.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' && links.length) { e.preventDefault(); links[Math.min(at + 1, links.length - 1)].focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); (at > 0 ? links[at - 1] : input).focus(); }
  if (e.key === 'Enter' && at < 0 && links[0]) { e.preventDefault(); links[0].click(); }
  if (e.key === 'Escape') { input.value = ''; list.hidden = true; input.blur(); }
});
document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.closest?.('.search')) list.hidden = true; }, 0));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { pinned = false; show(null); }
  if (e.key === '/' && !e.target.closest('input, textarea')) { e.preventDefault(); input.focus(); }
});

/* A symbol found by search is lit up on arrival */
function arrived(url) {
  const wanted = new URLSearchParams(url.search).get('symbol');
  if (wanted) { pinned = true; requestAnimationFrame(() => requestAnimationFrame(() => show(wanted))); }
  if (url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView();
}
if (location.search) arrived(location);

/* The map: pointing at a concept lights up everything it is built on; pointing at "=", the two it joins */
let above = null;
function light(id, ends) {
  const map = $('.graph');
  if (!map) return;
  if (!above || !map.contains(above.map)) above = { map: map.firstElementChild, ids: JSON.parse(map.dataset.above) };
  const on = new Set(ends ?? (id ? [id, ...(above.ids[id] ?? [])] : []));
  map.classList.toggle('lit', on.size > 0);
  $$('.node', map).forEach((n) => n.classList.toggle('on', on.has(n.dataset.id)));
  $$('path[data-from]', map).forEach((p) => p.classList.toggle('on', on.has(p.dataset.from) && on.has(p.dataset.to)));
  $$('[data-ends]', map).forEach((p) => p.classList.toggle('on', ends ? p.dataset.ends === ends.join(' ') : Boolean(id) && p.dataset.ends.split(' ').includes(id)));
}
const lightAt = (t) => light(t.closest?.('.graph .node')?.dataset.id ?? null, t.closest?.('.graph .sign a')?.dataset.ends.split(' '));
document.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch' && !editing()) lightAt(e.target); });
document.addEventListener('focusin', (e) => { if (!editing() && e.target.matches(':focus-visible')) lightAt(e.target); });

/* Where I was last */
function markLast() {
  const here = $('[data-concept]')?.dataset.concept;
  if (here) store.set('rl-last', here);
  const last = store.get('rl-last');
  $$('.graph .node, .list .node').forEach((n) => n.classList.toggle('last', n.dataset.id === last));
}
markLast();
if ($('.graph') && document.referrer.includes(base)) $$('.node.last').find((n) => n.offsetParent)?.scrollIntoView({ block: 'nearest' });
/* For the editor: the page was drawn again, and search looks through what it has now */
window.notebook = {
  arrived,
  redrawn(fresh) { resetSymbols(); above = null; light(null); markLast(); load = async () => fresh(); index = null; },
};

/* Editing: loaded when asked for, or when this tab is signed in already */
const edit = (asked) => {
  if (!window.notebook.editor) import(root.dataset.editor).then((m) => m.begin(asked));
};
const signedIn = () => { try { return sessionStorage.getItem('notebook-key'); } catch { return null; } };
if (root.dataset.editor) {
  if (window.wantsEdit) edit(true); // pressed before this file was here
  else if (signedIn()) edit(false);
  else if (store.get('notebook-owner') && location.pathname === `${base}/`) {
    // On a device where I have signed in before: what is only for me is not shown yet.
    const line = document.createElement('p');
    line.append(Object.assign(document.createElement('button'), { type: 'button', className: 'button sign-in-line', textContent: root.dataset.signedOut }));
    line.firstChild.dataset.editToggle = '';
    $('main').prepend(line);
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-edit-toggle]')) edit(true); });
  document.addEventListener('keydown', (e) => {
    if (window.notebook.editor || e.key !== 'e' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea')) return;
    e.preventDefault();
    edit(true);
  });
}

// Editing on the page, as in the RL academy notebook. Press e or "Edit", click a text, change it, save.
import { site, useStore } from '../lib/content.mjs';
import { NOTEBOOKS, renderMain, mainClass, pageTitle, searchIndex } from '../notebooks.mjs';
import { kindButtons } from '../entries/pages.mjs';
import { texts } from '../academy/content.mjs';
import { createActions } from './actions.mjs';

const root = document.documentElement;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const make = (tag, properties) => Object.assign(document.createElement(tag), properties);

/**
 * store: the files, see store.mjs. memory: get(name), set(name, value) in this browser.
 * page: { collection, slug }. address(page) shows the address of a page. signIn() asks for the key again.
 */
export function startEditor({ store, memory, page, base, address, signIn }) {
  useStore(store);
  const actions = createActions(store, { get: () => memory.get('undo'), set: (v) => memory.set('undo', v) }, NOTEBOOKS[page.collection].requests);
  const bar = $('.editbar');
  const labels = site().controls;
  const message = $('.message', bar);
  const undoButton = $('[data-undo]', bar);
  let open = null;
  let timer;
  const editing = () => root.classList.contains('editing');
  const call = async (action, body = {}) => {
    if (!actions[action]) throw new Error('This cannot be done here.');
    return actions[action]({ page, ...body });
  };

  /* Drawing the page */
  function refresh() {
    const html = renderMain(page, { base, edit: editing(), mine: true });
    if (html === null) { go({ collection: page.collection }); return; }
    const main = $('main');
    main.innerHTML = html;
    main.className = mainClass(page);
    document.title = pageTitle(page);
    const list = $('.nav [data-list]');
    if (page.slug) list.removeAttribute('aria-current'); else list.setAttribute('aria-current', 'page');
    if (editing()) $$('[data-kind]').forEach((el) => { el.tabIndex = 0; });
    undoButton.hidden = !editing() || !actions.canUndo();
    window.notebook?.redrawn(() => searchIndex(page.collection, true));
  }
  function go(next) {
    page = next;
    address(page);
    refresh();
    scrollTo(0, 0);
  }

  function notice(text) {
    if (store.conflict?.().length) { rest(); return; }
    clearTimeout(timer);
    message.textContent = text;
    undoButton.hidden = !editing() || !actions.canUndo();
    bar.classList.add('has-notice');
    timer = setTimeout(rest, 8000);
  }
  /** What stays at the bottom: a problem with saving, or how to edit. */
  function rest() {
    clearTimeout(timer);
    const both = store.conflict?.().length;
    const trouble = store.trouble?.();
    $$('[data-answer]', bar).forEach((b) => b.remove());
    message.textContent = both ? labels.changedElsewhere : trouble ? `${trouble.message} ${trouble.status === 401 ? '' : labels.notSaved}` : $('.graph')?.offsetParent ? labels.editingMap : labels.editing;
    bar.classList.toggle('has-notice', Boolean(both || trouble));
    const answer = (text, fn) => { const b = make('button', { type: 'button', className: 'button', textContent: text, onclick: fn }); b.dataset.answer = ''; message.after(b); };
    if (both) {
      const choose = (mine) => async () => { if (open && !(await open.finish())) return; store.resolve(mine); refresh(); notice(labels.saving); };
      answer(labels.takeOther, choose(false));
      answer(labels.keepMine, choose(true));
    } else if (trouble?.status === 401) answer(site().signIn.enter, signIn);
  }
  /** After a change: it is on the page, and the store says when it is on GitHub. */
  let did = '';
  const saved = (text) => { did = text; notice(store.pending?.() ? labels.saving : text); };
  /** News from the store. */
  function stored(state) {
    if (state.moved && !open) refresh();
    if (state.trouble || store.conflict().length) rest();
    else if (state.saved && !store.pending()) { $$('[data-answer]', bar).forEach((b) => b.remove()); notice(state.published ? labels.live : did || labels.saved); }
  }
  /** Back in this tab: take over what was changed on another device. */
  const look = async () => { if (!open && await store.refresh() && !open) refresh(); if (store.conflict().length) rest(); };
  const leave = async () => !open || open.finish();

  async function setEditing(on) {
    if (!on && open && !(await open.finish())) return;
    root.classList.toggle('editing', on);
    $$('.nav [data-edit-toggle]').forEach((b) => { b.setAttribute('aria-pressed', on); b.textContent = on ? labels.done : labels.edit; });
    clearTimeout(timer);
    rest();
    refresh();
    memory.set('editing', on ? 1 : null);
  }

  async function undo() {
    if (open && !(await open.finish())) return;
    try {
      const { page: at } = await call('undo');
      if (at && at.slug !== page.slug) go(at); else refresh();
      saved(labels.undone);
    } catch (e) { notice(e.message); }
  }

  /** Publish an entry as it is now, or take it back. */
  async function publish(action, file) {
    if (open && !(await open.finish())) return;
    try { await call(action, { file }); } catch (e) { notice(e.message); return; }
    refresh();
    saved(labels.saved);
  }

  /**
   * The editor itself: a text field in the place of the text.
   * voice: { current, names } whose words these are. turns: { current, text }: a thought can become text, and text a thought.
   */
  function mount(host, { kind, value, voice, turns, draft, onSave, onRemove, onMove, onOpen, onClose, onNext }) {
    const before = [...host.childNodes];
    const form = make('div', { className: `editor ${kind}` });
    const area = make('textarea', { value, rows: 1, spellcheck: kind !== 'math' });
    area.setAttribute('aria-label', kind === 'math' ? 'Formula in LaTeX' : 'Text');
    if (kind === 'math') { area.autocapitalize = 'off'; area.setAttribute('autocorrect', 'off'); }
    const preview = make('div', { className: 'preview' });
    const error = make('div', { className: 'error' });
    error.setAttribute('role', 'alert');
    const tools = make('div', { className: 'editor-tools' });
    const button = (text, fn, to = tools) => {
      const b = make('button', { type: 'button', className: 'button', textContent: text });
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(b); });
      to.append(b);
      return b;
    };
    let as = turns?.current;
    let by = voice?.current;
    const changed = () => area.value !== value || as !== turns?.current || by !== voice?.current;
    const attempt = async (fn) => { try { return { done: await fn() }; } catch (e) { error.textContent = e.message; area.focus(); return null; } };
    const store1 = async () => (changed() ? attempt(() => onSave(area.value, { as, by })) : { done: null });
    const leave = () => { open = null; memory.set('draft', null); };
    const close = () => {
      leave();
      if (onClose) { onClose(); return; }
      host.classList.remove('open'); host.replaceChildren(...before);
      host.focus({ preventScroll: true });
    };
    let busy = null;
    const save = () => (busy ??= saveOnce().finally(() => { busy = null; }));
    const saveOnce = async () => {
      if (open?.host !== host) return true;
      // Leaving an untouched or empty new field changes nothing.
      if (!changed() || (!area.value.trim() && !value)) { close(); return true; }
      const result = await store1();
      if (!result) return false;
      leave();
      if (result.done?.slug) { go({ collection: page.collection, slug: result.done.slug }); startFirst(); } else refresh();
      saved(labels.saved);
      return true;
    };
    button(labels.save, save);
    button(labels.cancel, close);
    if (onRemove) button(labels.remove, async () => {
      if (!(await attempt(onRemove))) return;
      leave(); refresh(); saved(labels.removed);
    });
    if (onMove) for (const [text, step] of [[labels.up, -1], [labels.down, 1]]) button(text, async () => {
      if (!(await store1())) return;
      const moved = await attempt(() => onMove(step));
      if (!moved) return;
      leave(); refresh(); saved(labels.moved);
      // Stay on the text that moved, so it can be moved again.
      const el = $(moved.done.find);
      if (!el) return;
      await edit(el, false);
      $$('.editor-tools .button', el).find((b) => b.textContent === text)?.focus({ preventScroll: true });
      (form.isConnected ? form : $('.editor', el) ?? el).scrollIntoView({ block: 'nearest' });
    });
    if (onOpen) button(labels.open, async () => { if (await store1()) { leave(); onOpen(); } });
    const pick = (names, current, choose, label) => {
      const group = make('span', { className: 'kinds' });
      if (label) group.append(make('span', { className: 'whose', textContent: label }));
      for (const [id, text] of Object.entries(names)) {
        const b = button(text, () => {
          choose(id);
          $$('.button', group).forEach((x) => x.setAttribute('aria-pressed', x === b));
          keep();
          area.focus();
        }, group);
        b.setAttribute('aria-pressed', id === current);
        if (label) b.classList.add(`by-${id}`);
      }
      tools.append(group);
    };
    if (turns) pick({ thought: labels.thought, [turns.text]: labels.text }, as, (id) => { as = id; form.classList.toggle('thought', id === 'thought'); });
    if (voice) pick(voice.names, by, (id) => { by = id; }, labels.whose);

    // What is typed is kept in this browser until it is saved, in case the page is closed.
    const keep = () => { if (draft) memory.set('draft', changed() ? { page, ...draft, value: area.value, as } : null); };
    const grow = () => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; };
    let wait; let turn = 0;
    const draw = () => {
      grow();
      error.textContent = '';
      if (!(kind === 'math' || (!['text', 'exact', 'date'].includes(kind) && area.value.includes('$')))) { preview.replaceChildren(); return; }
      clearTimeout(wait);
      wait = setTimeout(async () => {
        const mine = ++turn;
        try { const { html } = await call('preview', { kind, value: area.value }); if (mine === turn) preview.innerHTML = html; } catch (e) { if (mine === turn) error.textContent = e.message; }
      }, 150);
    };
    area.addEventListener('input', () => { draw(); keep(); });
    form.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.target !== area || e.isComposing) return;
      const single = ['text', 'date', 'math', 'heading'].includes(kind) || as === 'thought';
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (single && !e.shiftKey && !(kind === 'math' && area.value.includes('\n'))))) {
        e.preventDefault();
        const more = onNext && as === 'thought' && area.value.trim();
        save().then((ok) => { if (ok && more) onNext(); });
      }
    });
    form.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('a')) e.preventDefault(); });
    form.append(area, preview, error, tools);
    host.classList.add('open');
    host.replaceChildren(form);
    open = { host, finish: save, fill: (d) => { area.value = d.value; if (d.as && d.as !== as) $$('.kinds .button', tools).find((b) => b.getAttribute('aria-pressed') === 'false')?.click(); draw(); keep(); } };
    draw();
    area.focus({ preventScroll: true });
    area.setSelectionRange(area.value.length, area.value.length);
    form.scrollIntoView({ block: 'nearest' });
  }

  const fileOf = (el) => el.dataset.file ?? el.closest('[data-file]')?.dataset.file;
  /** The same place on a page that has been drawn again. */
  const again = (el) => {
    const same = el.dataset.path !== undefined ? `[data-path="${CSS.escape(el.dataset.path)}"]` : `[data-block="${el.dataset.block}"]`;
    return $$(same).find((x) => fileOf(x) === el.fromFile);
  };

  async function edit(el, finishFirst = true) {
    el.fromFile = fileOf(el);
    if (finishFirst && open) {
      if (!(await open.finish())) return;
      if (!el.isConnected) el = again(el);
      if (!el) return;
    }
    if (el.dataset.kind === 'choice') { choose(el); return; }
    const { path, block, item } = el.dataset;
    const file = fileOf(el);
    let got;
    try { got = await call('source', { file, path, block }); } catch (e) { notice(e.message); return; }
    const kind = got.kind ?? el.dataset.kind;
    const entry = file.endsWith('.md') && item !== undefined; // a whole entry, in the list of entries
    const step = block !== undefined ? el.closest('[data-stepid]')?.dataset.stepid : undefined;
    const mapEntry = file.endsWith('/map.yaml');
    const thought = file.endsWith('/thoughts.yaml');

    let voice;
    if (el.dataset.by || step) {
      const current = el.dataset.by ? (await call('source', { file, path: el.dataset.by })).value : el.closest('[data-stepid]').dataset.byVoice;
      voice = { current, names: texts().voices };
    }
    const mine = /^words\.\d+\.text$/.test(path ?? '') && file.endsWith('.mdx');
    const turns = ['thought', 'md'].includes(kind) && block !== undefined && !step ? { current: kind, text: 'md' }
      : thought ? { current: 'thought', text: 'word' } : mine ? { current: 'word', text: 'word' } : undefined;
    const turned = (as) => (thought || mine) && as !== turns.current;
    const remove = entry ? { file } : item !== undefined ? { file, item } : step && kind === 'math' ? { file, step } : null;
    const move = entry ? { file } : step && kind === 'math' ? { file, step } : item !== undefined && !mapEntry ? { file, item } : block !== undefined && !step ? { file, block } : null;
    mount(el, {
      kind, value: got.value, voice, turns, draft: { file, path, block },
      onSave: (value, { as, by }) => (turned(as) ? call('turn', { file, item, value })
        : call('save', { file, path, block, value, original: got.value, kind: block !== undefined && !step && as ? as : kind, by: by !== voice?.current ? by : undefined, byPath: el.dataset.by, step })),
      onRemove: remove ? () => call('remove', remove) : block !== undefined ? () => call('save', { file, block, kind, value: '' }) : null,
      onMove: move ? (by) => call('move', { ...move, by }) : null,
      onOpen: entry ? () => go({ collection: page.collection, slug: item }) : mapEntry && el.closest('.graph, .list') ? () => go({ collection: page.collection, slug: el.closest('[data-id]').dataset.id }) : null,
    });
  }

  /** Labels such as "Claude" or "Invented": pick another answer. */
  function choose(host) {
    const before = [...host.childNodes];
    const form = make('span', { className: 'editor choice' });
    const tools = make('span', { className: 'editor-tools' });
    const close = () => { host.classList.remove('open'); host.replaceChildren(...before); open = null; return true; };
    for (const [id, text] of Object.entries(texts()[host.dataset.set])) {
      const b = make('button', { type: 'button', className: 'button', textContent: text });
      b.setAttribute('aria-pressed', id === host.dataset.value);
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (id === host.dataset.value) { close(); return; }
        try { await call('save', { file: host.dataset.file, path: host.dataset.path, kind: 'choice', value: id }); } catch (err) { close(); notice(err.message); return; }
        open = null; refresh(); saved(labels.saved);
      });
      tools.append(b);
    }
    tools.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); host.focus(); } e.stopPropagation(); });
    form.append(tools);
    host.classList.add('open');
    host.replaceChildren(form);
    open = { host, finish: async () => close() };
    $('[aria-pressed="true"]', tools)?.focus();
  }

  /* "+ ...": something new in a list */
  const KINDS = { words: 'exact', beliefs: 'exact', questions: 'exact', '@thought': 'exact', '@symbols': 'math', 'example.lines': 'math', '@step': 'math', '@write': 'math' };
  const kindOf = (list) => KINDS[list.replace(/^\d+\./, '')] ?? 'text';
  async function add(button) {
    const { add: list, file, step } = button.dataset;
    const now = () => $$('[data-add]').find((b) => b.dataset.add === list && b.dataset.step === step && b.dataset.file === file);
    if (open && !(await open.finish())) return;
    if (!button.isConnected) button = now();
    if (!button) return;
    const host = make('div', { className: `new${list === '@thought' ? ' thought' : ''}` });
    button.after(host);
    const thought = list === '@thought';
    mount(host, {
      kind: kindOf(list), value: '', turns: thought ? { current: 'thought', text: 'thought' } : undefined,
      onSave: (value) => call('add', { file, list, step, value }),
      onNext: thought ? () => { const b = now(); if (b) add(b); } : null,
      onClose: () => host.remove(),
    });
    if (thought) $('.kinds', host)?.remove();
  }

  /* "+" between two blocks of an entry */
  const BLOCK = { paragraph: 'md', formula: 'math' };
  async function insert(button) {
    let host = button.closest('.insert');
    const at = host.dataset.insert;
    const last = host.classList.contains('open') && !host.dataset.opened;
    if (open) {
      const count = $$('[data-block]').length;
      if (!(await open.finish())) return;
      // At the end stays at the end, also when the text just saved became more blocks.
      if (!host.isConnected) host = last ? $('.insert.open') : $$('[data-block]').length === count ? $(`.insert[data-insert="${at}"]`) : null;
      if (!host) return;
    }
    const name = button.dataset.new;
    const kind = BLOCK[name] ?? name;
    const { file, insert: block } = host.dataset;
    const field = document.createElement(kind === 'heading' ? 'h2' : ['quote', 'note', 'thought'].includes(kind) ? 'blockquote' : 'div');
    if (kind === 'note') field.className = 'words by-me';
    const row = make('div', { className: `row ${kind} new` });
    row.append(field);
    host.before(row);
    mount(field, {
      kind, value: '', turns: ['thought', 'md'].includes(kind) ? { current: kind, text: 'md' } : undefined, draft: { file, insert: block, name },
      onSave: (value, { as }) => call('insert', { file, block, kind: as ?? kind, value }),
      // Enter after a thought starts the next one, in the same place.
      onNext: () => { const next = $$('.insert').find((i) => i.dataset.insert === String(Number(block) + 1)); if (next) openAt(next, 'thought'); },
      onClose: () => { row.remove(); refresh(); },
    });
  }
  const spread = (host) => { host.classList.add('open'); host.dataset.opened = '1'; host.innerHTML = kindButtons(); };
  const shut = (host) => {
    host.classList.remove('open'); delete host.dataset.opened;
    host.innerHTML = `<button type="button" class="plus" aria-label="${labels.insert}"></button>`;
  };
  const shutAll = () => $$('.insert[data-opened]').forEach(shut);
  const openAt = (host, name) => {
    if (!host.classList.contains('open')) spread(host);
    return insert($(`[data-new="${name}"]`, host));
  };
  const startFirst = () => openAt($('.insert.open'), 'thought');

  /** Text that was being typed when the page was closed. */
  async function restore() {
    const draft = memory.get('draft');
    if (!draft || (store.get(draft.file) ?? null) === null) return;
    if (draft.page.slug !== page.slug) go(draft.page);
    if (draft.name) { const host = $(`.insert[data-insert="${draft.insert}"]`) ?? $('.insert.open'); if (host) await openAt(host, draft.name); }
    else {
      const el = again({ dataset: { path: draft.path, block: draft.block }, fromFile: draft.file });
      if (el) await edit(el);
    }
    open?.fill?.(draft);
  }

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-edit-toggle]')) { setEditing(!editing()); return; }
    if (e.target.closest('[data-undo]')) { undo(); return; }
    const act = e.target.closest('[data-act]');
    if (act) { publish(act.dataset.act, act.dataset.of); return; }
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    if (editing() && moved) { moved = false; e.preventDefault(); return; }
    if (e.target.closest('.editor')) return;
    const text = editing() ? e.target.closest('[data-kind]') : null;
    // Pages of this notebook open here, so that new ones can be read before they are published.
    const link = e.target.closest('a[href]');
    if (link && !text) {
      const to = new URL(link.href, location.href);
      const here = link.getAttribute('href').startsWith(`${base}/`);
      if (here) {
        e.preventDefault();
        (async () => {
          if (open && !(await open.finish())) return;
          go({ collection: page.collection, slug: to.pathname.slice(base.length + 1).replace(/\/$/, '') || undefined });
          window.notebook?.arrived(to);
        })();
        return;
      }
    }
    if (!editing()) return;
    if (e.target.closest('.plus')) { shutAll(); const host = e.target.closest('.insert'); spread(host); $('button', host).focus({ preventScroll: true }); return; }
    const fresh = e.target.closest('[data-new]');
    if (fresh) { insert(fresh); return; }
    const adder = e.target.closest('[data-add]');
    if (adder) { add(adder); return; }
    shutAll();
    // The large formula is the result step: edit it where it stands.
    const headline = e.target.closest('[data-headline]');
    if (headline) {
      const step = document.getElementById(headline.dataset.headline);
      step.scrollIntoView({ block: 'center' });
      edit($('[data-kind=math]', step));
      return;
    }
    if (text) { e.preventDefault(); if (open?.host !== text) edit(text); return; }
    if (e.target.closest('main') && open) { e.preventDefault(); open.finish(); }
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'e' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setEditing(!editing()); }
    if (e.key === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey && editing()) { e.preventDefault(); undo(); }
    if (e.key === 'Escape') shutAll();
    if (e.key === 'Enter' && editing() && e.target.matches('[data-kind]')) { e.preventDefault(); e.target.click(); }
  });

  /* Moving a concept on the map: sideways only, because its row follows from what it uses */
  let moved = false;
  document.addEventListener('pointerdown', (e) => {
    moved = false;
    const li = e.target.closest('.graph li:not(.sign)');
    if (!li || !editing() || open || e.button) return;
    const map = li.closest('.graph');
    const left = Number(map.dataset.left);
    const column = map.firstElementChild.getBoundingClientRect().width / Number(map.style.getPropertyValue('--cols'));
    const start = Number(li.dataset.x);
    let x = start;
    const move = (m) => {
      if (!moved && Math.abs(m.clientX - e.clientX) < 6) return;
      moved = true;
      x = Math.max(0, Math.round((start + (m.clientX - e.clientX) / column) * 4) / 4);
      li.style.setProperty('--x', x - left + 0.5);
    };
    const stop = async () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop);
      if (x === start) return;
      try { await call('save', { file: `${page.collection}/map.yaml`, path: `${li.dataset.index}.x`, kind: 'text', value: String(x) }); } catch (err) { notice(err.message); return; }
      refresh();
      saved(labels.saved);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
  });
  document.addEventListener('dragstart', (e) => { if (editing() && e.target.closest?.('.graph')) e.preventDefault(); });
  addEventListener('beforeunload', (e) => { if (open || store.pending?.()) e.preventDefault(); });

  return { go, refresh, setEditing, restore, stored, look, leave };
}

// The files of one notebook while they are edited. What is typed is on the page at once and goes to GitHub
// a moment later: first everything that is only for me to the private repository, then the rest to the public one.
import { parse, stringify } from 'yaml';
import { publicFiles, mergeFiles, sameText } from '../private.mjs';

const sameMap = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

/** The order of the entries, changed here and on another device: mine, with what the other added or removed. */
export function joinLists(was, now, theirs) {
  if (theirs === was || theirs === now) return now;
  const [a, b, c] = [was, now, theirs].map((t) => parse(t ?? '') ?? []);
  const list = b.filter((s) => c.includes(s) || !a.includes(s));
  c.forEach((s, i) => { if (!list.includes(s) && !a.includes(s)) list.splice(i, 0, s); });
  return stringify(list);
}

/**
 * open, hidden: the two repositories, see github.mjs. texts: files that do not change here.
 * keep: get(), set(value) for changes that are not on GitHub yet, in this browser.
 * changed(state): called when saving starts, ends, or fails.
 */
export async function openStore({ collection, open, hidden, texts = {}, keep, changed = () => {}, wait = 1500 }) {
  const wanted = (file) => file === `${collection}.yaml` || file.startsWith(`${collection}/`);
  const load = async (repo, known) => {
    const commit = await repo.head();
    return known?.commit === commit ? known : repo.load(commit, wanted, known);
  };
  const [first, second] = await Promise.all([load(open), load(hidden)]);
  let pub = first; // what is in the public repository
  let priv = second; // what is in the private one
  let agreed = mergeFiles(pub.files, priv.files); // the two together, as last seen on GitHub
  let full = new Map(agreed); // the same with my changes
  let conflict = []; // files changed here and on another device: { file, theirs }
  let trouble = null;
  let timer; let running = null; let tries = 0; let stopped = false;

  const dirty = () => [...new Set([...agreed.keys(), ...full.keys()])].filter((f) => agreed.get(f) !== full.get(f));
  const changes = () => dirty().map((file) => ({ file, was: agreed.get(file) ?? null, now: full.get(file) ?? null }));
  const note = () => { const mine = changes(); keep.set(mine.length ? mine : null); };
  const put = (map, file, text) => { if (text === null || text === undefined) map.delete(file); else map.set(file, text); };

  /** Take what others have, and put my changes on it. mine: [{ file, was, now }] */
  function join(mine) {
    conflict = [];
    full = new Map(agreed);
    for (const { file, was, now } of mine) {
      const theirs = agreed.get(file) ?? null;
      if (file === `${collection}.yaml`) { put(full, file, joinLists(was, now, theirs)); continue; }
      if (theirs !== was && theirs !== now) conflict.push({ file, theirs });
      put(full, file, now);
    }
  }

  /** What each repository should hold, and what has to change for that. */
  function plan() {
    const target = publicFiles(full);
    // A new date alone is no reason to publish: it would show that I am working on something.
    for (const [file, text] of target) if (text !== pub.files.get(file) && sameText(file, text, pub.files.get(file))) target.set(file, pub.files.get(file));
    const secret = new Map([...full].filter(([file, text]) => target.get(file) !== text && !sameText(file, text, target.get(file))));
    const diff = (from, to) => Object.fromEntries([...new Set([...from.keys(), ...to.keys()])].filter((f) => from.get(f) !== to.get(f)).map((f) => [f, to.get(f) ?? null]));
    return { target, toOpen: diff(pub.files, target), toHidden: diff(priv.files, secret) };
  }

  async function fetchBoth() {
    const [a, b] = await Promise.all([load(open, pub), load(hidden, priv)]);
    if (a === pub && b === priv) return false;
    const mine = changes();
    const before = agreed;
    pub = a; priv = b; agreed = mergeFiles(pub.files, priv.files);
    join(mine);
    note();
    return !sameMap(before, agreed);
  }

  const message = (files) => {
    const name = (f) => f.replace(/\.[a-z]+$/, '');
    const main = Object.keys(files).sort((x, y) => y.split('/').length - x.split('/').length)[0];
    return `${files[main] === null ? 'Remove' : 'Edit'} ${name(main)}`;
  };

  async function push() {
    let published = false;
    for (let round = 0; ; round += 1) {
      const moved = await fetchBoth();
      if (conflict.length) return { conflict: true, moved };
      const going = new Map(full);
      const { target, toOpen, toHidden } = plan();
      try {
        // Nothing leaves the private repository before it is in the public one.
        const some = (test) => Object.fromEntries(Object.entries(toHidden).filter(([, text]) => test(text)));
        const hide = async (part) => {
          if (!Object.keys(part).length) return;
          const files = new Map(priv.files);
          for (const [file, text] of Object.entries(part)) put(files, file, text);
          priv = { commit: await hidden.commit(priv.commit, part, 'Edit'), files };
        };
        await hide(some((text) => text !== null));
        if (Object.keys(toOpen).length) { pub = { commit: await open.commit(pub.commit, toOpen, message(toOpen)), files: target }; published = true; }
        await hide(some((text) => text === null));
      } catch (e) {
        // Someone else, or my other device, was first: look again.
        if ([409, 422].includes(e.status) && round < 4) continue;
        throw e;
      }
      agreed = going;
      note();
      if (!dirty().length) return { published, moved };
    }
  }

  function sync() {
    clearTimeout(timer); timer = null;
    if (stopped || conflict.length || (!running && !dirty().length)) return Promise.resolve();
    running ??= (async () => {
      try {
        const { published, moved, conflict: both } = await push();
        trouble = null; tries = 0;
        changed({ saved: !both, published, moved });
      } catch (e) {
        trouble = e; tries += 1;
        if (e.status === 401) stopped = true;
        else timer = setTimeout(sync, Math.min(60, 2 ** tries * 2) * 1000);
        changed({ trouble: e });
      } finally { running = null; }
    })();
    return running;
  }

  const kept = keep.get();
  if (kept?.length) { join(kept); note(); if (dirty().length) timer = setTimeout(sync, wait); }

  return {
    get: (file) => texts[file] ?? full.get(file),
    files: () => [...full.keys()],
    set(files) {
      for (const [file, text] of Object.entries(files)) put(full, file, text);
      note();
      clearTimeout(timer);
      timer = setTimeout(async () => { await running; sync(); }, wait);
      changed({ saving: true });
    },
    pending: () => dirty().length > 0,
    trouble: () => trouble,
    conflict: () => conflict,
    /** Answer a conflict: my version of these files, or the other one. */
    resolve(mine) {
      for (const { file, theirs } of conflict) if (!mine) put(full, file, theirs);
      conflict = [];
      note();
      return sync();
    },
    /** Look for changes from another device. Answers whether there were any. */
    async refresh() {
      if (running || conflict.length || stopped) return false;
      if (dirty().length) { await sync(); return false; }
      try { return await fetchBoth(); } catch { return false; }
    },
    sync,
    stop() { stopped = true; clearTimeout(timer); },
  };
}

// What the page can ask for while editing. The same requests as in the notebook on my computer,
// answered in the browser: a change is applied to the store at once, and the store saves it.
import { EditError } from '../lib/yaml.mjs';

/** store: get(file), files(), set({ file: text or null }). memory: get(), set(list) for the undo steps. */
export function createActions(store, memory, requests) {
  let undoStack = memory.get() ?? [];

  const read = (file) => store.get(file) ?? (() => { throw new EditError('This is no longer here. Reload the page.'); })();
  const change = (after, page) => {
    const before = {};
    for (const file of Object.keys(after)) before[file] = store.get(file) ?? null;
    if (Object.keys(after).every((f) => before[f] === after[f])) return;
    store.set(after);
    undoStack = [...undoStack, { before, after, page }].slice(-50);
    memory.set(undoStack);
  };

  return {
    ...requests({ store, read, change, today: () => new Date().toLocaleDateString('en-CA') }),
    canUndo: () => undoStack.length > 0,
    undo: () => {
      const last = undoStack.at(-1);
      if (!last) throw new EditError('There is nothing to undo.');
      for (const [file, text] of Object.entries(last.after)) {
        if ((store.get(file) ?? null) !== text) throw new EditError('The text has changed since then, so this cannot be undone here.');
      }
      store.set(last.before);
      undoStack = undoStack.slice(0, -1);
      memory.set(undoStack);
      return { page: last.page };
    },
  };
}

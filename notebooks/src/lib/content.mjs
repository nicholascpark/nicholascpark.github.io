// Reads the content files. Where they come from is up to the store: a folder during a build,
// memory in the browser while editing.
import { parse } from 'yaml';

let store = null;
/** A store has get(file) and files(). */
export const useStore = (s) => { store = s; };

export function splitFile(source) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  return m ? { front: m[1], body: source.slice(m[0].length), head: m[0] } : { front: '', body: source, head: '' };
}

export const has = (file) => (store.get(file) ?? null) !== null;
export const read = (file) => store.get(file) ?? '';
export const readYaml = (file) => parse(read(file));
/** The names of the files in a folder that end in `end`, in order. */
export const list = (folder, end) => store.files().filter((f) => f.startsWith(`${folder}/`) && f.endsWith(end)).map((f) => f.slice(folder.length + 1)).sort();
export const site = () => readYaml('site.yaml');

export function formatDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return String(iso ?? '');
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

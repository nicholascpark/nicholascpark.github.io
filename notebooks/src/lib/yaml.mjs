// Changing one value of a YAML file, or of the front matter of a page, and leaving the rest as it is.
import { parseDocument } from 'yaml';
import { splitFile } from './content.mjs';

export class EditError extends Error {}
export const fail = (m) => { throw new EditError(m); };

export const keys = (path) => String(path).split('.').map((k) => (/^\d+$/.test(k) ? Number(k) : k));
export const YAML_OUT = { lineWidth: 0, singleQuote: true, flowCollectionPadding: false };
export const isYaml = (file) => file.endsWith('.yaml');

export function openYaml(file, source) {
  const parts = isYaml(file) ? { front: source, body: '' } : splitFile(source);
  const doc = parseDocument(parts.front);
  if (doc.errors.length) fail(`${file} has a YAML error: ${doc.errors[0].message}`);
  const close = () => (isYaml(file) ? doc.toString(YAML_OUT) : `---\n${doc.toString(YAML_OUT).trimEnd()}\n---\n${parts.body}`);
  return { doc, close };
}

/** An id that is not taken yet: name, name-2, name-3 ... */
export const unique = (id, taken) => { let n = 2; let out = id; while (taken.includes(out)) out = `${id}-${n++}`; return out; };

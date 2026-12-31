// The files in content/, for everything that runs outside the browser.
import fs from 'node:fs';
import path from 'node:path';

export function folderStore(folder = path.join(import.meta.dirname, '../content')) {
  const files = fs.readdirSync(folder, { recursive: true }).map((f) => String(f).split(path.sep).join('/')).filter((f) => /\.(ya?ml|mdx?)$/.test(f));
  return { get: (f) => (files.includes(f) ? fs.readFileSync(path.join(folder, f), 'utf8') : undefined), files: () => files };
}

import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

export const top = path.join(import.meta.dirname, '..');
/** Every browser of today reads woff2. keep(face): which parts of a font to take. */
const fonts = (keep) => ({
  name: 'fonts',
  setup(b) {
    b.onLoad({ filter: /\.css$/ }, async ({ path: file }) => ({
      loader: 'css',
      contents: (await fs.promises.readFile(file, 'utf8'))
        .replace(/@font-face\s*\{[^}]*\}/g, (face) => (keep(face) ? face : ''))
        .replace(/,\s*url\([^)]*\.(woff|ttf)\)\s*format\([^)]*\)/g, ''),
    }));
  },
});
export const bundle = (entryPoints, { keep = () => true, ...options }) => build({
  entryPoints: Object.fromEntries(Object.entries(entryPoints).map(([k, f]) => [k, path.join(top, f)])),
  bundle: true, format: 'esm', target: 'es2022', minify: true, legalComments: 'none', plugins: [fonts(keep)],
  ...options, loader: { '.yaml': 'text', ...options.loader },
});

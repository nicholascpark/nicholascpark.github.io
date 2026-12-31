// Builds the whole site into one folder:  node scripts/build.mjs [folder]
// The homepage is copied as it is. The notebooks are drawn from content/.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { useStore } from '../src/lib/content.mjs';
import { NOTEBOOKS, slugs, searchIndex } from '../src/notebooks.mjs';
import { publicFiles } from '../src/private.mjs';
import { notebookPage, missingPage } from '../src/page.mjs';
import { folderStore } from './folder.mjs';
import { bundle, top } from './bundle.mjs';

const origin = 'https://nicholascpark.github.io';
const out = path.resolve(process.argv[2] ?? path.join(top, 'dist/site'));
const repo = path.join(top, '..');
// Only what the site needs is published, not the whole repository.
const COPY = ['index.html', 'favicon.ico', 'site', 'edit'];

const folder = folderStore();
// Nothing that is only for me belongs in this repository. If it is there by mistake, it is still not shown.
const files = publicFiles(new Map(folder.files().map((f) => [f, folder.get(f)])));
useStore({ get: (f) => files.get(f), files: () => [...files.keys()] });

fs.mkdirSync(out, { recursive: true });
if (fs.readdirSync(out).length) {
  if (!fs.existsSync(path.join(out, 'notebooks-build'))) throw new Error(`${out} has other files in it.`);
  fs.rmSync(out, { recursive: true });
}
const write = (file, text) => { const to = path.join(out, file); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); };
write('notebooks-build', '');
write('.nojekyll', '');
for (const f of COPY) if (fs.existsSync(path.join(repo, f))) fs.cpSync(path.join(repo, f), path.join(out, f), { recursive: true });

const made = await bundle(
  { site: 'src/client/site.js', editor: 'src/editor/start.js', style: 'src/styles.css' },
  { outdir: path.join(out, 'notebooks'), write: false, loader: { '.woff2': 'file' }, assetNames: 'fonts/[name]-[hash]' },
);
const assets = {};
for (const f of made.outputFiles) {
  const name = path.relative(out, f.path);
  write(name, f.contents);
  // The address changes with the file, so that no browser keeps an old one.
  assets[path.parse(name).name] = `/${name}?v=${createHash('sha256').update(f.contents).digest('hex').slice(0, 10)}`;
}

let pages = 0;
for (const collection of Object.keys(NOTEBOOKS)) {
  for (const slug of [undefined, ...slugs(collection)]) {
    write(path.join(collection, slug ?? '', 'index.html'), notebookPage({ collection, slug }, { origin, assets }));
    pages += 1;
  }
  write(`${collection}/search.json`, JSON.stringify(searchIndex(collection)));
}
write('404.html', missingPage({ collections: Object.keys(NOTEBOOKS), assets }));
console.log(`${pages} pages in ${path.relative(process.cwd(), out) || out}`);

// The entries of a notebook such as Writings: one Markdown file each, in the order of a list.
import { readYaml, has, read, splitFile } from '../lib/content.mjs';
import { arranged } from './files.mjs';
import { parse } from 'yaml';

export function entries(collection) {
  const slugs = readYaml(`${collection}.yaml`) ?? [];
  return slugs.map((slug, index) => ({ ...entry(collection, slug), index })).filter((e) => e.file);
}

export function entry(collection, slug) {
  const file = `${collection}/${slug}.md`;
  if (!has(file)) return null;
  const { front, body } = splitFile(arranged(read(file)));
  return { slug, file, body, ...parse(front) };
}

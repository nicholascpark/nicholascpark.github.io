// The entries of a notebook such as Writings: one Markdown file each, in the order of a list.
import { readYaml, has, read, splitFile } from '../lib/content.mjs';
import { parse } from 'yaml';

/** What can stand above the text of an entry. Each is optional: an empty one is only shown while editing. */
export const FIELDS = { writings: ['question', 'thesis'], 'rl-projects': [] };
/** Fields with emphasis and $math$. The title and subtitle are plain. */
export const RICH = new Set(['question', 'thesis']);

export function entries(collection) {
  const slugs = readYaml(`${collection}.yaml`) ?? [];
  return slugs.map((slug, index) => ({ ...entry(collection, slug), index })).filter((e) => e.file);
}

export function entry(collection, slug) {
  const file = `${collection}/${slug}.md`;
  if (!has(file)) return null;
  const { front, body } = splitFile(read(file));
  return { slug, file, body, ...parse(front) };
}

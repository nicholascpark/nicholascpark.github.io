// The files of RL Academy.
import { parse } from 'yaml';
import { list, read, readYaml, splitFile } from '../lib/content.mjs';

const HOME = 'rl-academy';
export const MAP = `${HOME}/map.yaml`;
export const SYMBOLS = `${HOME}/symbols.yaml`;
export const TEXTS = `${HOME}/site.yaml`;
/** What I am still thinking about a concept. This file is never public. */
export const THOUGHTS = `${HOME}/thoughts.yaml`;
export const conceptFile = (id) => `${HOME}/concepts/${id}.mdx`;

export const texts = () => readYaml(TEXTS);
export const symbols = () => (readYaml(SYMBOLS) ?? []).map((s, i) => ({ ...s, path: `${i}` }));
export const map = () => (readYaml(MAP) ?? []).map((entry, index) => ({ ...entry, index }));
export const thoughts = () => readYaml(THOUGHTS) ?? {};
export const life = () => list(`${HOME}/life`, '.yaml').map((f) => ({ slug: f.replace(/\.yaml$/, ''), file: `${HOME}/life/${f}`, ...readYaml(`${HOME}/life/${f}`) }));
const mdx = (folder) => list(`${HOME}/${folder}`, '.mdx').map((f) => {
  const file = `${HOME}/${folder}/${f}`;
  const { front, body } = splitFile(read(file));
  return { slug: f.replace(/\.mdx$/, ''), file, body, ...parse(front) };
});
export const concepts = () => mdx('concepts');
/** Equations that join two concepts. */
export const relations = () => mdx('relations');

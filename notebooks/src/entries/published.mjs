// An entry as I am writing it, and what others get to read of it once I publish it.
// The title, the subtitle and the text can be published. Private notes never are.
import { has, read, splitFile } from '../lib/content.mjs';
import { openYaml, fail } from '../lib/yaml.mjs';
import { publicBody } from './markdown.mjs';

/** The published version of a file stands beside it in the editor's store, under this name. */
export const PUBLISHED = 'published/';
/** Fields of older entries, now private notes: see arranged() in files.mjs. */
const OWN = ['question', 'thesis'];

function withoutThoughts(source) {
  const { head, body } = splitFile(source);
  const text = publicBody(body);
  return text === body.trim() ? source : `${head}\n${text}\n`;
}

/** What others read when this is published. */
export function toPublish(source) {
  const { doc, close } = openYaml('entry.md', source);
  for (const field of OWN) doc.delete(field);
  return withoutThoughts(close());
}

const undated = (text) => text.replace(/^updated: .*$/m, '');
/** 'private', 'public', or 'changed': published, with newer changes that are only for me */
export function state(file) {
  if (!has(PUBLISHED + file)) return 'private';
  return undated(toPublish(read(file))) === undated(read(PUBLISHED + file)) ? 'public' : 'changed';
}

export function checkReady(source) {
  const text = toPublish(source);
  if (!splitFile(text).body.trim()) fail('There is no text to publish yet. Your notes stay private.');
  return text;
}

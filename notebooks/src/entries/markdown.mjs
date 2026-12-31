// The text of an entry: plain Markdown with $math$. Every block of it can be edited on the page.
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import { fromHtml } from 'hast-util-from-html';
import { toHtml } from 'hast-util-to-html';
import { visit } from 'unist-util-visit';
import { renderMath } from '../lib/math.mjs';

export const MARK = /^\s*\[!(note|thought)\][ \t]*\n?/i;

export const parseBody = (body) => unified().use(remarkParse).use(remarkMath).parse(body);
export const blocks = (tree) => tree.children;

/** math, heading, md, quote, and two quotes with a mark: [!NOTE] stands in the margin, [!THOUGHT] is only for me */
export function blockKind(node) {
  if (node.type === 'math' || node.type === 'heading') return node.type;
  if (node.type !== 'blockquote') return 'md';
  const first = node.children[0]?.children?.[0];
  return (first?.type === 'text' && MARK.exec(`${first.value}\n`)?.[1].toLowerCase()) || 'quote';
}

/** The text of an entry without my thoughts: what others get to read. */
export function publicBody(body) {
  return blocks(parseBody(body)).filter((node) => blockKind(node) !== 'thought')
    .map((node) => body.slice(node.position.start.offset, node.position.end.offset)).join('\n\n');
}

function tidy() {
  return (tree) => {
    // "<" is a character, not HTML.
    visit(tree, 'html', (node, i, parent) => {
      const text = { type: 'text', value: node.value };
      parent.children[i] = parent.type === 'root' ? { type: 'paragraph', children: [text], data: node.data } : text;
    });
    // A link leads to a page or a mail address, never to code.
    visit(tree, ['link', 'definition', 'image'], (node) => { if (/^\s*[a-z][a-z0-9+.-]*:/i.test(node.url) && !/^\s*(https?|mailto):/i.test(node.url)) node.url = ''; });
    visit(tree, 'blockquote', (node) => {
      if (blockKind(node) === 'quote') return;
      const first = node.children[0].children;
      first[0].value = first[0].value.replace(MARK, '');
      if (!first[0].value) first.shift();
      if (!first.length) node.children.shift();
    });
    // The title is the only h1.
    visit(tree, 'heading', (node) => { node.depth = Math.max(2, node.depth); });
    // A new line stays a new line.
    visit(tree, 'text', (node, i, parent) => {
      if (!node.value.includes('\n')) return;
      const parts = node.value.split('\n').flatMap((value, n) => [...(n ? [{ type: 'break' }] : []), ...(value ? [{ type: 'text', value }] : [])]);
      parent.children.splice(i, 1, ...parts);
      return i + parts.length;
    });
    visit(tree, (node) => node.type === 'math' || node.type === 'inlineMath', (node) => {
      const display = node.type === 'math';
      node.data = {
        hName: display ? 'div' : 'span',
        hProperties: { ...(display ? node.data?.hProperties : {}), className: [display ? 'math' : 'imath'] },
        hChildren: fromHtml(renderMath(node.value, { display }), { fragment: true }).children,
      };
    });
  };
}

const draw = unified().use(tidy).use(remarkRehype);
const html = (tree) => toHtml(draw.runSync(tree)).trim();

/** One block as HTML, with the attributes given for its outer element. */
export function renderBlock(node, attributes = {}) {
  node.data = { ...node.data, hProperties: attributes };
  return html({ type: 'root', children: [node] });
}

/** Text that is not in a file yet, for the preview under the editor. */
export const renderText = (text) => html(parseBody(String(text)));

/** Someone's exact words: no Markdown at all, only escaping and line breaks. */
export const escapeHtml = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The words of an entry without its Markdown, for search. */
export function plainText(body) {
  const found = [];
  visit(parseBody(body), (n) => ['text', 'inlineCode', 'code', 'html'].includes(n.type), (n) => { found.push(n.value); });
  return found.map((t) => t.replace(MARK, '')).join(' ').replace(/\s+/g, ' ');
}

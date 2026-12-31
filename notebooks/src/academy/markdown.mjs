// One remark plugin, used both for the MDX bodies and for short text in front matter.
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMath from 'remark-math';
import remarkMdx from 'remark-mdx';
import remarkRehype from 'remark-rehype';
import { fromHtml } from 'hast-util-from-html';
import { toHtml } from 'hast-util-to-html';
import { visit } from 'unist-util-visit';
import { renderMath, remember } from '../lib/math.mjs';
import { escapeHtml } from '../entries/markdown.mjs';
import { symbols as allSymbols } from './content.mjs';

const EDITABLE = new Set(['paragraph', 'heading', 'list', 'blockquote', 'math']);

/** The blocks of an MDX body that can be edited on the page, in document order. */
export function editableBlocks(tree) {
  const blocks = [];
  const walk = (node) => {
    for (const child of node.children ?? []) {
      if (EDITABLE.has(child.type)) blocks.push(child);
      else if (child.type === 'mdxJsxFlowElement') walk(child);
    }
  };
  walk(tree);
  return blocks;
}

export const stepId = (node) => node.attributes?.find((a) => a.name === 'id')?.value;
export const steps = (tree) => {
  const found = [];
  visit(tree, 'mdxJsxFlowElement', (n) => { if (n.name === 'Step') found.push(n); });
  return found;
};

/** The formula of a step, and its place among the editable blocks of its file. */
export function stepParts(node) {
  const attr = (name) => node.attributes?.find((a) => a.name === name)?.value;
  return { tex: node.children.find((n) => n.type === 'math')?.value ?? '', by: attr('by') ?? 'claude', cite: attr('cite') };
}

export function parseBody(body) {
  return unified().use(remarkParse).use(remarkMdx).use(remarkMath).parse(body);
}

export function remarkNotebook(options = {}) {
  return (tree) => {
    const symbols = options.symbols ?? allSymbols();

    if (!options.inline) {
      if (options.edit) editableBlocks(tree).forEach((node, i) => {
        node.data ??= {};
        node.data.hProperties = { ...node.data.hProperties, 'data-block': String(i), 'data-kind': node.type === 'math' ? 'math' : 'md' };
      });
      const numbers = {};
      steps(tree).forEach((node, i) => {
        numbers[stepId(node)] = i + 1;
        node.attributes.push({ type: 'mdxJsxAttribute', name: 'n', value: String(i + 1) });
      });
      // [step](#split) is shown as "step 2", and stays right when steps move.
      visit(tree, 'link', (node) => {
        const n = numbers[node.url.replace(/^#/, '')];
        if (n && node.children[0]?.value === 'step') node.children[0].value = `step\u00a0${n}`;
      });
      // [step](return#recursion) is a result of another concept. Its name and number are looked up when the page is drawn.
      visit(tree, 'link', (node, i, parent) => {
        if (!/^[a-z0-9][a-z0-9-]*(#.+)?$/.test(node.url)) return;
        const plain = node.children[0]?.value;
        parent.children[i] = {
          type: 'mdxJsxTextElement', name: 'Ref', children: [],
          attributes: [['to', node.url], ...(plain && plain !== 'step' ? [['text', plain]] : [])].map(([name, value]) => ({ type: 'mdxJsxAttribute', name, value })),
        };
      });
    }

    // In short text, "<" is a character, not HTML.
    visit(tree, 'html', (node) => { node.type = 'text'; });

    visit(tree, (node) => node.type === 'math' || node.type === 'inlineMath', (node) => {
      const display = node.type === 'math';
      const html = renderMath(node.value, { symbols, display });
      node.data = {
        hName: display ? 'div' : 'span',
        hProperties: { ...(display ? node.data?.hProperties : {}), className: [display ? 'math' : 'imath'] },
        hChildren: fromHtml(html, { fragment: true }).children,
      };
    });
  };
}

/** Short text from front matter: Markdown emphasis, links and $math$. Returns HTML. */
export const renderText = remember((text, symbols) => {
  const value = String(text ?? '');
  const html = String(unified()
    .use(remarkParse).use(remarkMath)
    .use(remarkNotebook, { inline: true, symbols })
    .use(remarkRehype).use(function html() { this.compiler = (t) => toHtml(t); })
    .processSync(value)).trim();
  const single = html.match(/^<p>([\s\S]*)<\/p>$/);
  return single && !single[1].includes('<p>') ? single[1] : html;
});

/** Someone's exact words: no Markdown at all, only escaping and line breaks. */
export const renderExact = (text) => escapeHtml(text).replace(/\n/g, '<br>');

/**
 * The body of a concept as HTML. step(attributes, html) draws one step around its text,
 * ref({ to, text }) a result of another concept.
 */
export function renderBody(body, { symbols, edit, step, ref }) {
  const attributes = (node) => Object.fromEntries(node.attributes.map((a) => [a.name, a.value]));
  const hast = unified().use(remarkNotebook, { symbols, edit }).use(remarkRehype, {
    handlers: {
      mdxJsxFlowElement: (state, node) => ({ type: 'element', tagName: 'x-step', properties: {}, data: attributes(node), children: state.all(node) }),
      mdxJsxTextElement: (state, node) => fromHtml(ref(attributes(node)), { fragment: true }).children,
    },
  }).runSync(parseBody(body));
  return hast.children.map((n) => (n.tagName === 'x-step' ? step(n.data, toHtml(n.children)) : toHtml(n))).join('');
}

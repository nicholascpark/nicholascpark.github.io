// The map as a graph with two kinds of link.
// A line from A down to B: a step in B uses a result of A. Read from the derivations; only concepts without
// one name what they use by hand ("from"). These lines never form a circle.
// "=" between A and B: an equation joins them, in relations/. It has no direction.
import { visit } from 'unist-util-visit';
import { concepts, map, relations, MAP } from './content.mjs';
import { parseBody, steps, stepId, stepParts } from './markdown.mjs';

/** The concepts and steps a derivation cites: [step](other#its-step) */
export function citations(tree) {
  const found = [];
  visit(tree, 'link', (n) => {
    const m = /^([a-z0-9][a-z0-9-]*)(?:#(.+))?$/.exec(n.url);
    if (m) found.push({ to: m[1], step: m[2] });
  });
  return found;
}

const derivation = (page) => {
  const tree = page && parseBody(page.body);
  const list = tree ? steps(tree).map((node, n) => ({ id: stepId(node), n: n + 1, ...stepParts(node) })) : [];
  return {
    page, steps: list, cited: tree ? citations(tree) : [], written: list.length > 0,
    // The result: the step that others start from. The last one, unless the file names another.
    result: list.find((s) => s.id === page?.result) ?? list.at(-1),
  };
};

/** Everything the map and the pages need, by id. */
export function graph(entries = map(), pages = concepts(), joins = relations()) {
  const written = Object.fromEntries(pages.map((c) => [c.slug, c]));
  const links = joins.map((r) => ({ id: r.slug, ends: r.between ?? [], ...derivation(r) }));
  // A step that cites an equation between two concepts uses both of them.
  const uses = (id) => links.find((r) => r.id === id)?.ends ?? [id];
  const nodes = entries.map((entry, i) => {
    const page = written[entry.id];
    const d = derivation(page);
    return {
      id: entry.id, index: entry.index ?? i, private: entry.private, x: entry.x, name: entry.name, ...d,
      // Questions asked before there was a derivation stay in map.yaml.
      questions: [
        ...(page?.questions ?? []).map((q, k) => ({ ...q, file: page.file, path: `questions.${k}` })),
        ...(entry.questions ?? []).map((q, k) => ({ ...q, file: MAP, path: `${entry.index ?? i}.questions.${k}` })),
      ].sort((a, b) => String(b.date).localeCompare(String(a.date))),
      parents: [...new Set(d.written ? d.cited.flatMap((c) => uses(c.to)) : entry.from ?? [])],
      children: [],
    };
  });
  const by = Object.fromEntries(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    n.parents = n.parents.filter((p) => by[p] && p !== n.id);
    for (const p of n.parents) by[p].children.push(n.id);
  }
  for (const r of links) {
    r.name = r.ends.map((id) => by[id]?.name ?? id).join(', ');
    by[r.id] ??= r;
  }
  return { nodes, by, relations: links.filter((r) => r.ends.length === 2 && r.ends.every((id) => nodes.includes(by[id]))) };
}

/** All concepts under a concept, at any distance. */
export function ancestors(by, id, seen = new Set()) {
  for (const p of by[id]?.parents ?? []) if (!seen.has(p)) { seen.add(p); ancestors(by, p, seen); }
  return seen;
}

/** A circle of concepts that use each other, or null. */
export function cycle({ nodes, by }) {
  const state = {};
  const walk = (id, trail) => {
    if (state[id] === 2) return null;
    if (state[id] === 1) return [...trail.slice(trail.indexOf(id)), id];
    state[id] = 1;
    for (const p of by[id].parents) { const c = walk(p, [...trail, id]); if (c) return c; }
    state[id] = 2;
    return null;
  };
  for (const n of nodes) { const c = walk(n.id, []); if (c) return c; }
  return null;
}

/** Every direct use. "implied" ones also follow from a longer path, so they are drawn fainter. */
export function edges({ nodes, by }) {
  return nodes.flatMap((n) => n.parents.map((p) => ({
    from: p, to: n.id, known: by[p].written && n.written,
    implied: n.parents.some((q) => q !== p && ancestors(by, q).has(p)),
  })));
}

// How wide a concept is drawn, in columns of the narrowest map (10.5rem). An estimate from the number of characters.
const COLUMN = 189;
const drawnLines = (tex) => String(tex).replace(/\\(begin|end)\{[^}]*\}/g, '').split('\\\\')
  .map((line) => line.replace(/\\(big|Big|bigg|left|right|quad|qquad|mathbb|mathrm|operatorname|text|frac|[,;:! |])(?![a-zA-Z])/g, '').replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}_^&\s\\]/g, '').length);
export function size(node) {
  if (!node.written) return { w: (Math.min(171, node.name.length * 7.9) + 22) / COLUMN, h: 1 };
  const lines = drawnLines(node.result.tex);
  return { w: (Math.max(node.name.length * 9.2, ...lines.map((n) => n * 9.4)) + 24) / COLUMN, h: 1 + 0.38 * (lines.length - 1) };
}

/** Move the concepts of one row apart, as little as possible, keeping their order. */
function spread(row) {
  row.sort((a, b) => a.x - b.x);
  let offset = 0;
  const groups = [];
  row.forEach((p, i) => {
    if (i) offset += (row[i - 1].w + p.w) / 2;
    p.offset = offset;
    groups.push({ sum: p.x - offset, n: 1 });
    while (groups.length > 1 && groups.at(-2).sum / groups.at(-2).n > groups.at(-1).sum / groups.at(-1).n) {
      const last = groups.pop();
      groups.at(-1).sum += last.sum; groups.at(-1).n += last.n;
    }
  });
  let i = 0;
  for (const { sum, n } of groups) for (let k = 0; k < n; k++, i++) { row[i].x = sum / n + row[i].offset; delete row[i].offset; }
}

/**
 * Where each concept stands: the middle (x, y), its width and height, all in columns and rows.
 * The row follows from the lines: always below everything it uses. The column is stored in map.yaml,
 * so the map keeps its shape. Neighbours move aside only as far as a new concept needs.
 */
export function layout(g) {
  if (cycle(g)) return g.nodes.map((n, i) => ({ id: n.id, x: (i % 4) * 1.5, row: Math.floor(i / 4), y: Math.floor(i / 4) + 0.5, w: 1, h: 1 }));
  const row = {};
  const depth = (id) => (row[id] ??= Math.max(-1, ...g.by[id].parents.map(depth)) + 1);
  g.nodes.forEach((n) => depth(n.id));
  // Something that uses nothing itself stands just above the first concept that uses it.
  for (const n of g.nodes) {
    if (!n.parents.length && n.children.length) row[n.id] = Math.max(0, Math.min(...n.children.map((c) => row[c])) - 1);
  }
  const placed = [];
  const put = (n, x) => placed.push({ id: n.id, x, row: row[n.id], ...size(n) });
  for (const n of g.nodes) if (typeof n.x === 'number') put(n, n.x);
  for (const n of g.nodes) {
    if (typeof n.x === 'number') continue;
    const { w } = size(n);
    const free = (x) => !placed.some((p) => p.row === row[n.id] && Math.abs(p.x - x) < (p.w + w) / 2);
    const over = n.parents.map((p) => placed.find((q) => q.id === p)?.x).filter((x) => x !== undefined);
    const want = over.length ? Math.round((over.reduce((a, b) => a + b, 0) / over.length) * 4) / 4 : 0;
    // A free place nearby, or else in between: the neighbours move aside.
    const near = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1].map((d) => want + d);
    put(n, near.find((x) => x >= 0 && free(x)) ?? want);
  }
  const rows = Math.max(-1, ...placed.map((p) => p.row)) + 1;
  let top = 0;
  for (let r = 0; r < rows; r++) {
    const here = placed.filter((p) => p.row === r);
    spread(here);
    const height = Math.max(1, ...here.map((p) => p.h));
    for (const p of here) p.y = top + height / 2;
    top += height;
  }
  return placed;
}

/** The points a line passes, from top to bottom, going around the concepts in the rows between its ends. */
export function route(from, to, places) {
  const points = [from];
  for (let r = from.row + 1; r < to.row; r++) {
    const here = places.filter((p) => p.row === r);
    if (!here.length) continue;
    const { y } = here[0];
    const straight = from.x + ((to.x - from.x) * (y - from.y)) / (to.y - from.y);
    const hit = (x) => here.find((p) => Math.abs(p.x - x) < p.w / 2 + 0.04);
    // Every gap beside a concept of this row; the nearest one that is free.
    const gaps = [straight, ...here.flatMap((p) => [p.x - p.w / 2 - 0.05, p.x + p.w / 2 + 0.05])].filter((x) => !hit(x));
    const x = gaps.sort((a, b) => Math.abs(a - straight) - Math.abs(b - straight))[0] ?? straight;
    points.push({ x, y });
  }
  return [...points, to];
}

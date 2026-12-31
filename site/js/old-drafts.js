/**
 * The earlier editor at /edit/ kept unpublished text in the browser it was typed in.
 * This page only reads that text and offers it as a file. It changes and sends nothing.
 */
(function () {
  const place = document.getElementById('drafts');
  const found = {};
  try {
    for (const key of Object.keys(localStorage)) {
      const [, kind, path] = /^(draft|notebook):(.*)$/.exec(key) || [];
      if (!kind) continue;
      let value = localStorage.getItem(key);
      try { value = JSON.parse(value); } catch (e) { /* kept as it is */ }
      if (value) found[path] = { ...found[path], [kind]: value };
    }
  } catch (e) { /* storage blocked */ }

  const paths = Object.keys(found);
  const say = (text) => { const p = document.createElement('p'); p.textContent = text; place.append(p); };
  if (!paths.length) { say('None here. Look in every browser and on every device where you used the old editor.'); return; }

  // Every text there is, under its own name.
  const lines = [];
  const write = (name, value, depth) => {
    if (value === null || value === undefined || value === '' || name === 'sha') return;
    if (typeof value !== 'object') { lines.push(`${'#'.repeat(Math.min(6, depth))} ${name}`, '', String(value), ''); return; }
    lines.push(`${'#'.repeat(Math.min(6, depth))} ${name}`, '');
    Object.entries(value).forEach(([key, inner]) => write(Array.isArray(value) ? String(Number(key) + 1) : key, inner, depth + 1));
  };
  paths.forEach((path) => write(path, found[path], 1));
  const text = `${lines.join('\n')}\n`;

  say(`${paths.length} found. Download them before clearing this browser.`);
  const link = document.createElement('a');
  link.textContent = 'Download';
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  link.download = 'old-drafts.md';
  const p = document.createElement('p');
  p.append(link);
  place.append(p);
  const shown = document.createElement('pre');
  shown.style.whiteSpace = 'pre-wrap';
  shown.textContent = text;
  place.append(shown);
}());

// One whole HTML page, as it is published.
import { createHash } from 'node:crypto';
import { site } from './lib/content.mjs';
import { escapeHtml as esc } from './entries/markdown.mjs';
import { renderMain, renderNav, renderFoot, mainClass, pageTitle, description } from './notebooks.mjs';

const THEME = "try{document.documentElement.dataset.theme=localStorage.getItem('theme')==='light'?'light':'dark'}catch{}";
// Remembers a press on Edit until the script that answers it has loaded.
const EARLY = "addEventListener('click',(e)=>{if(e.target.closest('[data-edit-toggle]'))window.wantsEdit=true})";
const hash = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
/** Only our own scripts run, and they can reach only this site and GitHub: the owner signs in here. */
const policy = (...scripts) => `default-src 'none'; script-src 'self' ${scripts.map(hash).join(' ')}; connect-src 'self' https://api.github.com; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https:; base-uri 'none'; form-action 'none'`;

const head = ({ title, text, address, indexed = true, assets, scripts = [] }) => `<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy(THEME, ...scripts)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>${text ? `
<meta name="description" content="${esc(text)}">` : ''}${indexed ? `
<link rel="canonical" href="${esc(address)}">
<meta property="og:title" content="${esc(title)}">${text ? `
<meta property="og:description" content="${esc(text)}">` : ''}
<meta property="og:url" content="${esc(address)}">` : `
<meta name="robots" content="noindex">`}
<meta name="referrer" content="strict-origin-when-cross-origin">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/site/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/site/apple-touch-icon.png">
<link rel="stylesheet" href="${assets.style}">
<script>${THEME}</script>`;

export function notebookPage(page, { origin, assets }) {
  const base = `/${page.collection}`;
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark" data-base="${base}" data-editor="${assets.editor}" data-signed-out="${esc(site().signIn.signedOut)}">
<head>
${head({ title: pageTitle(page), text: description(page), address: `${origin}${base}/${page.slug ? `${page.slug}/` : ''}`, assets, scripts: [EARLY] })}
<script>${EARLY}</script>
<script type="module" src="${assets.site}"></script>
</head>
<body>
${renderNav(page, { base })}
<main id="main"${mainClass(page) ? ` class="${mainClass(page)}"` : ''}>${renderMain(page, { base })}</main>
${renderFoot()}
</body>
</html>
`;
}

/** A page that is only for me, or not published yet, has no file: this one sends me to the editor, which can open it. */
export function missingPage({ collections, assets }) {
  const go = `(()=>{const m=/^\\/(${collections.join('|')})\\/([a-z0-9-]+)\\/?$/.exec(location.pathname);let k;try{k=sessionStorage.getItem('notebook-key')}catch{}if(m&&k)location.replace('/'+m[1]+'/?open='+m[2])})()`;
  const s = site();
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
${head({ title: s.controls.missing, indexed: false, assets, scripts: [go] })}
<script>${go}</script>
</head>
<body>
<nav class="nav" aria-label="Main"><a href="/">${esc(s.home)}</a></nav>
<main id="main"><p>${esc(s.controls.missing)}</p></main>
</body>
</html>
`;
}

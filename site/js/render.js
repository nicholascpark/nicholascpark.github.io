/**
 * Site renderer: reads the explicitly public site/profile.json and the lists in COLLECTIONS.
 * Essay pages arrive already rendered and only take the theme toggle from here.
 * Private resume sources and generated drafts are never fetched by the browser.
 */

const SITE_BREAKPOINTS = {
  compact: 820,
  handset: 640,
};

function computeSiteCapabilities() {
  var width = window.innerWidth || document.documentElement.clientWidth || 0;
  var touch = window.matchMedia('(hover: none)').matches ||
    window.matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints || 0) > 0;
  var compact = width <= SITE_BREAKPOINTS.compact;
  var handset = width <= SITE_BREAKPOINTS.handset;
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return {
    width: width,
    touch: touch,
    compact: compact,
    handset: handset,
    reducedMotion: reducedMotion,
    mobileLite: touch || compact,
  };
}

function applySiteCapabilities() {
  var capabilities = computeSiteCapabilities();
  var root = document.documentElement;

  root.classList.toggle('is-touch', capabilities.touch);
  root.classList.toggle('is-compact', capabilities.compact);
  root.classList.toggle('is-handset', capabilities.handset);
  root.classList.toggle('is-mobile-lite', capabilities.mobileLite);
  root.classList.toggle('is-reduced-motion', capabilities.reducedMotion);
  root.dataset.viewportMode = capabilities.handset ? 'handset' : (capabilities.compact ? 'compact' : 'wide');
  root.dataset.motionMode = capabilities.mobileLite ? 'lite' : 'full';

  window.__siteCapabilities = capabilities;
  window.dispatchEvent(new CustomEvent('site:capabilitieschange', { detail: capabilities }));
  return capabilities;
}

function getSiteCapabilities() {
  return window.__siteCapabilities || applySiteCapabilities();
}

window.getSiteCapabilities = getSiteCapabilities;

var capabilitySyncFrame = 0;

applySiteCapabilities();
window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', applySiteCapabilities);

window.addEventListener('resize', function () {
  if (capabilitySyncFrame) return;
  // On a phone, a height-only change is the address bar sliding away.
  var current = getSiteCapabilities();
  if (current.touch && window.innerWidth === current.width) return;

  capabilitySyncFrame = requestAnimationFrame(function () {
    capabilitySyncFrame = 0;
    applySiteCapabilities();
  });
});

/* --- Theme detection --- */

function getStoredTheme() {
  var storedTheme = null;
  try { storedTheme = localStorage.getItem('theme'); } catch (e) { /* storage blocked */ }
  return storedTheme === 'dark' || storedTheme === 'light'
    ? storedTheme
    : null;
}

function isDarkMode() {
  // Default to dark on every device while honoring an explicit light preference.
  return getStoredTheme() !== 'light';
}

function applyThemeMeta(theme) {
  var themeColorMeta = document.querySelector('meta[name="theme-color"]');
  var colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');

  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', theme === 'dark' ? '#0c0b09' : '#faf9f7');
  }

  if (colorSchemeMeta) {
    colorSchemeMeta.setAttribute('content', theme === 'dark' ? 'dark' : 'light');
  }
}

// Apply theme immediately to avoid flash
var initialTheme = isDarkMode() ? 'dark' : 'light';
document.documentElement.setAttribute('data-theme', initialTheme);
applyThemeMeta(initialTheme);
document.documentElement.classList.add('is-loading');

(async function () {
  const root = document.getElementById('root');
  if ('static' in root.dataset) {
    if (root.dataset.edit && isOwner()) {
      const separator = elText('span', '\u00b7', 'separator');
      separator.setAttribute('aria-hidden', 'true');
      root.querySelector('.links-row').append(separator, editLink(root.dataset.edit));
    }
    root.querySelector('.site-header').appendChild(createThemeToggle());
    document.documentElement.classList.remove('is-loading');
    return;
  }

  // The no-script header doubles as the loading and failure state.
  root.innerHTML = root.querySelector('noscript').textContent;

  try {
    const [nicholas, projects, writings] = await Promise.all([
      fetchJson('site/profile.json'),
      // The rest of the page stands without these lists.
      fetchJson('rl-projects/index.json').catch(() => null),
      fetchJson('writings/index.json').catch(() => null),
    ]);
    const siteContent = nicholas;
    document.title = nicholas.name;
    document.querySelector('meta[name="description"]').setAttribute('content', nicholas.description);

    const main = document.createElement('main');
    main.append(
      createSectionDivider(), renderAbout(siteContent),
      createSectionDivider(), renderProjects(nicholas)
    );
    Object.entries({ 'rl-projects': projects, writings }).forEach(([folder, pieces]) => {
      if (!pieces) return;
      const section = renderPieces(folder, pieces);
      if (isOwner()) section.append(editLink(`new/${folder}`));
      main.append(createSectionDivider(), section);
    });
    main.append(createSectionDivider(), renderInterests(nicholas));
    root.replaceChildren(renderHeader(nicholas), main, renderFooter(nicholas));

    // Scroll-triggered reveals
    initScrollReveals();
    if (window.rebuildContentMask) window.rebuildContentMask();
    document.documentElement.classList.remove('is-loading');
    document.documentElement.classList.remove('has-load-error');
  } catch (err) {
    console.error('Failed to render site:', err);
    const notice = elText('p', 'The rest of this page did not load. Please refresh.', 'tagline');
    notice.setAttribute('role', 'status');
    root.querySelector('.links-row').before(notice);
    document.documentElement.classList.remove('is-loading');
    document.documentElement.classList.add('has-load-error');
  }
})();

/* --- Data fetching --- */

async function fetchJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Failed to fetch ${path}: ${response.status}`);
  return response.json();
}

/* --- Section divider --- */

// One vertex of the solid, drawn as the same pentagon that marks its corners.
// The edges on either side are drawn in the stylesheet.
function createSectionDivider() {
  const divider = el('div', 'section-divider reveal');
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '-1 -1 2 2');
  svg.setAttribute('aria-hidden', 'true');
  const vertex = document.createElementNS(svgNS, 'polygon');
  vertex.setAttribute('points', '0,-1 .951,-.309 .588,.809 -.588,.809 -.951,-.309');
  svg.appendChild(vertex);
  divider.appendChild(svg);
  return divider;
}

/* --- Render functions --- */

function renderHeader(profile) {
  const header = el('header', 'site-header');

  header.appendChild(elText('h1', profile.name));

  const tagline = el('p', 'tagline');
  profile.tagline.split(' \u00b7 ').forEach((part, i) => {
    if (i > 0) tagline.appendChild(elText('span', ' \u00b7 ', 'tagline-sep'));
    tagline.appendChild(elText('span', part, 'tagline-part'));
  });
  header.appendChild(tagline);

  // Links row
  const links = el('nav', 'links-row');
  links.setAttribute('aria-label', 'Contact and profiles');
  const linkData = [
    { label: 'GitHub', url: profile.links.github },
    { label: 'LinkedIn', url: profile.links.linkedin },
  ];
  if (profile.links.email) {
    linkData.push({ label: 'Email', url: `mailto:${profile.links.email}` });
  }
  if (profile.ventures && profile.ventures.length > 0 && profile.ventures[0].url) {
    linkData.push({ label: 'Venture', url: profile.ventures[0].url });
  }
  if (profile.links.academy) {
    linkData.push({ label: 'RL Academy', url: profile.links.academy, sameSite: true });
  }

  linkData.forEach((link, i) => {
    if (i > 0) {
      const sep = el('span', 'separator');
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = '\u00b7';
      links.appendChild(sep);
    }
    const a = document.createElement('a');
    a.href = link.url;
    a.textContent = link.label;
    if (!link.sameSite && !link.url.startsWith('mailto:')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    links.appendChild(a);
  });

  header.appendChild(links);

  header.appendChild(createThemeToggle());

  return header;
}

// Sits at the right of the page header.
function createThemeToggle() {
  const toggle = document.createElement('button');
  toggle.className = 'theme-toggle';
  toggle.setAttribute('aria-label', 'Toggle dark mode');
  toggle.setAttribute('aria-pressed', String(isDarkMode()));
  setToggleIcon(toggle, isDarkMode());
  var themeTransition = null;
  toggle.addEventListener('click', function () {
    var root = document.documentElement;
    var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';

    function applyTheme() {
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) { /* storage blocked */ }
      applyThemeMeta(next);
      setToggleIcon(toggle, next === 'dark');
      toggle.setAttribute('aria-pressed', String(next === 'dark'));
      window.dispatchEvent(new Event('site:themechange'));
    }

    // One crossfade of the whole page, canvas included. Per-element colour
    // transitions are held off so nothing trails behind the background.
    root.classList.add('is-switching-theme');
    if (!document.startViewTransition || getSiteCapabilities().reducedMotion) {
      applyTheme();
      root.getBoundingClientRect(); // settle the new colours before transitions return
      root.classList.remove('is-switching-theme');
      return;
    }

    // A quick second click skips the first crossfade; only the latest one cleans up.
    var transition = document.startViewTransition(applyTheme);
    themeTransition = transition;
    transition.ready.catch(function () { /* skipped */ });
    transition.finished.finally(function () {
      if (transition === themeTransition) root.classList.remove('is-switching-theme');
    });
  });
  return toggle;
}

function renderAbout(siteContent) {
  const section = el('section', 'section reveal');

  section.appendChild(elText('h2', 'About', 'section-title'));

  const prose = el('div', 'section-prose');
  siteContent.about.forEach(function (text) {
    const p = document.createElement('p');
    p.textContent = keepHyphens(text.trim());
    prose.appendChild(p);
  });

  section.appendChild(prose);
  return section;
}

function renderInterests(nicholas) {
  const section = el('section', 'section reveal');
  section.appendChild(elText('h2', 'Interests', 'section-title'));

  const list = el('ul', 'interests-list');
  list.setAttribute('role', 'list'); // Safari drops it with list-style: none

  nicholas.interests.forEach((interest) => {
    const li = document.createElement('li');

    const name = el('h3', 'interest-name');
    name.textContent = interest.name;
    li.appendChild(name);

    const desc = el('div', 'interest-description');
    desc.textContent = interest.description.trim();
    li.appendChild(desc);

    list.appendChild(li);
  });

  section.appendChild(list);
  return section;
}

function renderProjects(nicholas) {
  const section = el('section', 'section reveal');
  section.appendChild(elText('h2', 'Selected Work', 'section-title'));

  const list = el('ul', 'projects-list');
  list.setAttribute('role', 'list'); // Safari drops it with list-style: none

  nicholas.projects.featured.forEach((project) => {
    const li = document.createElement('li');

    const name = el('h3', 'project-name');
    const a = document.createElement('a');
    a.href = project.url;
    a.textContent = project.name;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    name.appendChild(a);
    li.appendChild(name);

    const tagline = el('div', 'project-tagline');
    tagline.textContent = keepHyphens(project.tagline);
    li.appendChild(tagline);

    list.appendChild(li);
  });

  section.appendChild(list);
  return section;
}

// Folder → title. scripts/build_writings.py holds the same titles.
const COLLECTIONS = {
  'rl-projects': 'RL Environments & Projects',
  writings: 'Writings',
};
const RECENT_PIECES = 5;

// The editor leaves this mark in the owner's browser. It only shows shortcuts:
// changing anything still takes the token, and GitHub's permission.
function isOwner() {
  try { return localStorage.getItem('editor') === 'yes'; } catch (e) { return false; }
}

/** A shortcut into the editor: a file to open, or new/<folder>. */
function editLink(target) {
  const labels = { 'new/writings': '+ New piece', 'new/rl-projects': '+ New project' };
  const link = elText('a', labels[target] || 'Edit', 'edit-link');
  link.href = `/edit/#${target}`;
  return link;
}

function renderPieces(folder, pieces, limit = RECENT_PIECES) {
  const section = el('section', 'section reveal');
  section.appendChild(elText('h2', COLLECTIONS[folder], 'section-title'));

  const list = el('ul', 'writings-list');
  list.setAttribute('role', 'list'); // Safari drops it with list-style: none

  pieces.slice(0, limit).forEach((piece) => {
    const li = document.createElement('li');

    const name = el('h3', 'writing-name');
    const a = elText('a', piece.title);
    a.href = piece.url;
    name.appendChild(a);
    li.appendChild(name);

    const date = elText('time', piece.dateLabel, 'writing-date');
    date.dateTime = piece.date;
    li.appendChild(date);

    if (piece.description) {
      li.appendChild(elText('p', keepHyphens(piece.description), 'writing-description'));
    }

    list.appendChild(li);
  });

  section.appendChild(pieces.length ? list : elText('p', 'Nothing published yet.', 'writing-description'));

  if (pieces.length > limit) {
    const all = elText('a', 'See all', 'writings-all');
    all.href = `/${folder}/`;
    section.appendChild(all);
  }
  return section;
}

function renderFooter(profile) {
  const footer = el('footer', 'site-footer reveal');
  const p = document.createElement('p');
  p.innerHTML = `&copy; ${new Date().getFullYear()} ${profile.name}`;
  footer.appendChild(p);

  return footer;
}

/* --- Utilities --- */

// Keep compound words whole at line ends (word joiner after the hyphen).
function keepHyphens(text) {
  return text.replace(/(\w)-(?=\w)/g, '$1-\u2060');
}

function el(tag, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  return element;
}

function elText(tag, text, className) {
  const element = el(tag, className);
  element.textContent = text;
  return element;
}

/* --- Scroll-triggered reveals --- */

function initScrollReveals() {
  const revealEls = document.querySelectorAll('.reveal');
  const capabilities = getSiteCapabilities();
  if (capabilities.reducedMotion) {
    revealEls.forEach((element) => element.classList.add('revealed'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('revealed');
          observer.unobserve(entry.target);
        }
      });
    },
    {
      threshold: capabilities.mobileLite ? 0.08 : 0.15,
      rootMargin: capabilities.mobileLite ? '0px 0px -20px 0px' : '0px 0px -40px 0px',
    }
  );

  revealEls.forEach((el) => observer.observe(el));
}

/* --- Theme toggle icons (SVG) --- */

function setToggleIcon(btn, isDark) {
  if (isDark) {
    // Sun icon
    btn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>';
  } else {
    // Crescent moon icon
    btn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  }
}

/**
 * Private editor at /edit/: the homepage itself, with its text editable in place.
 *
 * The page is public, like every file here; GitHub decides who can publish.
 * Publishing commits to the repository with the owner's access token, and GitHub
 * refuses anyone without write access.
 *
 * The token stays in this variable: it is never stored, so no other page or
 * script on the site can read it. The browser's password manager can fill it in.
 * Unpublished text is kept in this browser until it is published or discarded.
 */
(function () {
  const REPO = 'nicholascpark/nicholascpark.github.io';
  const BRANCH = 'main';
  const PROFILE = 'site/profile.json';
  const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new' +
    '?name=Website+editor&target_name=nicholascpark&contents=write&expires_in=90';

  const root = document.getElementById('root');
  let token = '';

  /* --- GitHub --- */

  async function github(path, options = {}) {
    let response;
    try {
      response = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
        method: options.method || 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
        body: options.body && JSON.stringify({ ...options.body, branch: BRANCH }),
      });
    } catch (error) {
      throw new Error('Could not reach GitHub. Check your connection and try again.');
    }
    if (response.ok) return response.json();
    const error = new Error({
      401: 'GitHub did not accept this token. It may have expired.',
      403: 'This token is not allowed to do that. It needs “Contents: Read and write” on this repository.',
      404: 'Not found. Check that the token includes this repository.',
      409: 'The published version changed after you opened this. Reload this page and sign in again; your text is kept.',
      422: 'GitHub refused the change. A piece with this title may already exist.',
    }[response.status] || `GitHub returned an error (${response.status}). Try again in a minute.`);
    error.status = response.status;
    throw error;
  }

  async function readFile(path) {
    const file = await github(`/contents/${path}?ref=${BRANCH}`);
    const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, '')), (c) => c.charCodeAt(0));
    return { path, sha: file.sha, text: new TextDecoder().decode(bytes) };
  }

  function writeFile(path, text, sha, message) {
    let binary = '';
    new TextEncoder().encode(text).forEach((byte) => { binary += String.fromCharCode(byte); });
    return github(`/contents/${path}`, { method: 'PUT', body: { message, content: btoa(binary), sha } });
  }

  /* --- Unpublished text, kept in this browser --- */

  let storageWorks = true;

  function createStore(prefix) {
    const memory = new Map();
    return {
      get(path) {
        if (!memory.has(path)) {
          try { memory.set(path, JSON.parse(localStorage.getItem(prefix + path))); } catch (e) { return null; }
        }
        return memory.get(path);
      },
      set(path, value) {
        memory.set(path, value);
        try { localStorage.setItem(prefix + path, JSON.stringify(value)); } catch (e) { storageWorks = false; }
      },
      clear(path) {
        memory.delete(path);
        try { localStorage.removeItem(prefix + path); } catch (e) { /* storage blocked */ }
      },
      paths() {
        let stored = [];
        try { stored = Object.keys(localStorage).filter((key) => key.startsWith(prefix)); } catch (e) { /* blocked */ }
        return [...new Set([...memory.keys(), ...stored.map((key) => key.slice(prefix.length))])]
          .filter((path) => this.get(path));
      },
    };
  }

  const drafts = createStore('draft:');
  // Notes behind each piece. They are private: nothing here is ever sent to GitHub.
  const notebooks = createStore('notebook:');

  window.addEventListener('beforeunload', (event) => {
    if (!storageWorks && (drafts.paths().length || notebooks.paths().length)) event.preventDefault();
  });

  /* --- Page pieces --- */

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function button(label, onClick, className = 'edit-button') {
    const node = elText('button', label, className);
    node.type = onClick ? 'button' : 'submit';
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }

  // A text box that looks like the text it replaces and grows with it.
  function textBox(label, value, { oneLine = false, placeholder = '', onInput } = {}) {
    const box = el('textarea', 'in-place');
    box.rows = 1;
    box.value = value;
    box.placeholder = placeholder;
    box.setAttribute('aria-label', label);
    const fit = () => {
      if (CSS.supports('field-sizing', 'content')) return;
      box.style.height = 'auto';
      box.style.height = `${box.scrollHeight}px`;
    };
    box.addEventListener('input', () => {
      if (oneLine && /[\r\n]/.test(box.value)) box.value = box.value.replace(/\s*[\r\n]+\s*/g, ' ');
      fit();
      onInput(box.value);
    });
    if (oneLine) box.addEventListener('keydown', (event) => { if (event.key === 'Enter') event.preventDefault(); });
    requestAnimationFrame(fit);
    return box;
  }

  /** The bar along the bottom. run() works through one action at a time and shows its failure. */
  function createBar(...buttons) {
    const node = el('div', 'edit-bar');
    const status = el('p', 'status');
    status.setAttribute('role', 'status');
    node.append(status, ...buttons);
    return {
      node,
      say(message) { status.textContent = message; },
      async run(busy, action) {
        if (root.inert) return;
        root.inert = true;
        status.textContent = busy;
        try {
          await action();
        } catch (error) {
          status.textContent = error.message;
        }
        root.inert = false;
      },
    };
  }

  function draftMessage(draft, sha) {
    if (!draft) return '';
    return draft.sha === sha
      ? 'Your unpublished changes are back.'
      : 'Your unpublished changes are back, but the published version has changed since. Publishing replaces it.';
  }

  /* --- Sign in --- */

  function showSignIn() {
    const form = el('form', 'sign-in');
    const input = (label, attributes) => {
      const wrapper = elText('label', label);
      wrapper.appendChild(Object.assign(document.createElement('input'), attributes));
      form.appendChild(wrapper);
      return wrapper.lastElementChild;
    };
    // The account name lets password managers save the token under it.
    input('Account', { value: REPO.split('/')[0], autocomplete: 'username', readOnly: true });
    const key = input('GitHub access token', { type: 'password', autocomplete: 'current-password', required: true });

    const status = el('p', 'status');
    status.setAttribute('role', 'status');
    const hint = el('p', 'hint');
    const link = elText('a', 'Create a token on GitHub');
    link.href = TOKEN_PAGE;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    hint.append('No token yet? ', link,
      `. Choose “Only select repositories”, pick ${REPO.split('/')[1]}, and check that Contents is “Read and write”. ` +
      'Let your browser save it as a password; this page does not keep it.');

    form.append(button('Sign in', null, 'edit-button primary'), status, hint);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (token) return;
      token = key.value.trim();
      status.textContent = 'Signing in…';
      try {
        const repo = await github('');
        if (!repo.permissions || !repo.permissions.push) {
          throw new Error('This GitHub account cannot edit this site.');
        }
        await openHomepage();
        document.documentElement.classList.add('editing');
      } catch (error) {
        token = '';
        status.textContent = error.message;
      }
    });
    root.querySelector('main').replaceChildren(elText('h1', 'Edit', 'page-title'), form);
  }

  /* --- Homepage --- */

  // Lists whose items can be added, moved, and removed.
  const LISTS = {
    about: { section: 0, add: 'Paragraph', blank: '' },
    'projects.featured': { section: 1, add: 'Project', blank: { name: '', url: '', tagline: '' }, first: '.name' },
    interests: { section: 3, add: 'Interest', blank: { name: '', description: '' }, first: '.name' },
  };
  const HEADER_LINKS = {
    GitHub: 'links.github', LinkedIn: 'links.linkedin', Email: 'links.email',
    Venture: 'ventures.0.url', 'RL Academy': 'links.academy',
  };

  const at = (data, key) => key.split('.').reduce((part, k) => (part === undefined ? part : part[k]), data);

  function put(data, key, value) {
    if (key.startsWith('ventures.') && !data.ventures.length) data.ventures.push({ name: '', url: '' });
    const keys = key.split('.');
    const last = keys.pop();
    keys.reduce((part, k) => part[k], data)[last] = value;
  }

  // What to commit: trimmed text, and no venture without a link.
  function tidy(data) {
    const result = JSON.parse(JSON.stringify(data), (key, value) => (typeof value === 'string' ? value.trim() : value));
    result.ventures = result.ventures.filter((venture) => venture.url);
    return result;
  }

  function findProblem(data) {
    const isLink = (url) => /^(https?:\/\/|\/)\S+$/.test(url);
    const links = [data.links.github, data.links.linkedin, ...data.ventures.map((v) => v.url),
      ...data.projects.featured.map((p) => p.url)];
    if (data.links.academy) links.push(data.links.academy);
    if (!links.every(isLink)) return 'Every link needs to start with https://. Check the header and Selected Work.';
    if (data.links.email && !/^\S+@\S+$/.test(data.links.email)) return 'The email address does not look right.';
    if (!data.tagline) return 'The tagline is empty.';
    if (data.about.some((text) => !text)) return 'A paragraph in About is empty. Write it or remove it.';
    if (data.projects.featured.some((p) => !p.name || !p.tagline)) return 'A project in Selected Work is unfinished.';
    if (data.interests.some((i) => !i.name || !i.description)) return 'An interest is unfinished.';
    return '';
  }

  async function readWritings() {
    const files = await github(`/contents/writings?ref=${BRANCH}`);
    const pieces = await Promise.all(files
      .filter((file) => file.type === 'file' && file.name.endsWith('.md'))
      .map(async ({ name }) => {
        const path = `writings/${name}`;
        const { text } = await readFile(path);
        try { return { path, ...parseWriting(text) }; } catch (e) {
          return { path, title: name, date: '', description: e.message };
        }
      }));
    return pieces.sort((a, b) => b.date.localeCompare(a.date)).map((piece) => ({
      ...piece,
      url: `/${piece.path.slice(0, -3)}/`,
      dateLabel: piece.date && formatDate(piece.date),
    }));
  }

  async function openHomepage(message) {
    const [file, pieces] = await Promise.all([readFile(PROFILE), readWritings()]);
    const writings = [...piecesInProgress(), ...pieces];
    let published = JSON.parse(file.text);
    let sha = file.sha;
    const draft = drafts.get(PROFILE);
    let data = draft ? draft.data : structuredClone(published);
    let open = null; // { key, before }: the text being edited, and the page as it was

    const publish = button('Publish', () => bar.run('Publishing…', async () => {
      close();
      const result = tidy(data);
      result.ventures.forEach((venture) => { venture.name = venture.name || venture.url; });
      const problem = findProblem(result);
      if (problem) throw new Error(problem);
      const saved = await writeFile(PROFILE, JSON.stringify(result, null, 2) + '\n', sha, 'Update homepage text');
      sha = saved.content.sha;
      published = result;
      data = structuredClone(result);
      keep();
      render();
      bar.say('Published. The site updates in a minute or two.');
    }), 'edit-button primary');
    const discard = button('Discard', () => {
      if (!confirm('Discard your unpublished changes to the homepage?')) return;
      open = null;
      data = structuredClone(published);
      keep();
      render();
      bar.say('');
    });
    const bar = createBar(publish, discard);

    function keep() {
      const changed = !same(tidy(data), published);
      if (changed) drafts.set(PROFILE, { sha, data });
      else drafts.clear(PROFILE);
      publish.disabled = discard.disabled = !changed;
    }

    function edit(key, before = structuredClone(data)) {
      close();
      open = { key, before };
      bar.say('');
      render();
    }

    function close() {
      if (!open) return;
      open = null;
      render();
    }

    function cancel() {
      data = open.before;
      keep();
      close();
    }

    // Puts the text box, and for a list item its tools, where the text was.
    function placeEditor(node, key) {
      const item = /^(about|projects\.featured|interests)\.(\d+)/.exec(key);
      const editor = el('div', 'editor');
      const isLink = /^(links|ventures)\./.test(key);
      const label = isLink ? `${node.textContent} link`
        : key === 'tagline' ? 'Tagline'
          : { name: 'Name', tagline: 'Description', description: 'Description' }[key.split('.').pop()] || 'Paragraph';
      const box = (name, k, options) => textBox(name, at(data, k) || '', {
        ...options, onInput(value) { put(data, k, value); keep(); },
      });

      editor.append(box(label, key, { oneLine: true, placeholder: label }));
      if (/^projects\..*\.name$/.test(key)) {
        const link = box('Link', key.replace(/name$/, 'url'), { oneLine: true, placeholder: 'https://' });
        link.classList.add('link-box');
        editor.append(link);
      }
      const tools = el('div', 'editor-tools');
      tools.append(button('Done', close), button('Cancel', cancel));
      if (item) {
        const list = at(data, item[1]);
        const index = Number(item[2]);
        const move = (to) => {
          list.splice(to, 0, ...list.splice(index, 1));
          keep();
          edit(key.replace(item[0], `${item[1]}.${to}`), open.before);
        };
        if (index > 0) tools.append(button('Move up', () => move(index - 1)));
        if (index < list.length - 1) tools.append(button('Move down', () => move(index + 1)));
        tools.append(button('Remove', () => { list.splice(index, 1); keep(); close(); }));
      } else if (/links\.(email|academy)|ventures/.test(key)) {
        tools.append(elText('span', 'Leave blank to hide it', 'hint'));
      }
      editor.append(tools);
      editor.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') cancel();
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) close();
      });

      if (node.matches('a') && isLink) node.replaceWith(editor);
      else (node.closest('h3') || node).replaceChildren(editor);
      const first = editor.querySelector('textarea');
      first.focus({ preventScroll: true });
      first.setSelectionRange(first.value.length, first.value.length);
      editor.scrollIntoView({ block: 'nearest' });
    }

    function mark(node, key, empty) {
      node.dataset.edit = key;
      node.dataset.empty = empty;
      if (!node.matches('a')) node.tabIndex = 0;
    }

    function render() {
      const scroll = window.scrollY;
      const header = renderHeader(data);
      const sections = [renderAbout(data), renderProjects(data), renderWritings(writings, Infinity), renderInterests(data)];
      const main = document.createElement('main');
      sections.forEach((section) => main.append(createSectionDivider(), section));

      mark(header.querySelector('.tagline'), 'tagline', 'Tagline');
      const nav = header.querySelector('.links-row');
      nav.querySelectorAll('a').forEach((a) => mark(a, HEADER_LINKS[a.textContent], ''));
      Object.entries(HEADER_LINKS).forEach(([label, key]) => {
        if (nav.querySelector(`[data-edit="${key}"]`)) return;
        const add = button(label, () => edit(key), 'add');
        if (open && open.key === key) mark(add, key, '');
        nav.append(add);
      });

      sections[0].querySelectorAll('p').forEach((p, i) => mark(p, `about.${i}`, 'Paragraph'));
      sections[1].querySelectorAll('li').forEach((li, i) => {
        mark(li.querySelector('a'), `projects.featured.${i}.name`, 'Name');
        mark(li.querySelector('.project-tagline'), `projects.featured.${i}.tagline`, 'Description');
      });
      sections[3].querySelectorAll('li').forEach((li, i) => {
        mark(li.querySelector('.interest-name'), `interests.${i}.name`, 'Name');
        mark(li.querySelector('.interest-description'), `interests.${i}.description`, 'Description');
      });
      Object.entries(LISTS).forEach(([key, { section, add, blank, first = '' }]) => {
        sections[section].append(button(add, () => {
          close();
          const before = structuredClone(data);
          at(data, key).push(structuredClone(blank));
          keep();
          edit(`${key}.${at(data, key).length - 1}${first}`, before);
        }, 'add'));
      });

      const openPiece = (path) => bar.run('Opening…', () => openWriting(path));
      sections[2].querySelectorAll('li').forEach((li, i) => {
        if (!isNew(writings[i].path) && drafts.get(writings[i].path)) li.append(elText('p', 'Unpublished changes', 'writing-description'));
        li.querySelector('a').addEventListener('click', (event) => {
          event.preventDefault();
          openPiece(writings[i].path);
        });
      });
      sections[2].append(button('New piece', () => openPiece(`new/${Date.now()}`), 'add'));

      root.replaceChildren(header, main, renderFooter(data), bar.node);
      if (open) {
        const node = root.querySelector(`[data-edit="${open.key}"]`);
        // A header link that was just blanked is now an add button, still marked.
        if (node) placeEditor(node, open.key);
      }
      window.scrollTo(0, scroll);
    }

    root.onclick = (event) => {
      if (event.target.closest('.editor')) return;
      const node = event.target.closest('[data-edit]');
      if (node) {
        event.preventDefault();
        edit(node.dataset.edit);
      } else if (open && !event.target.closest('button')) {
        close();
      }
    };
    root.onkeydown = (event) => {
      if (event.key === 'Enter' && event.target.matches('[data-edit]:not(a, button)')) {
        event.preventDefault();
        edit(event.target.dataset.edit);
      }
    };

    keep();
    render();
    bar.say(message || draftMessage(draft, sha) || 'Click any text to edit it.');
  }

  /* --- Writings --- */

  const BLANK_WRITING = { title: '', date: '', description: '', question: '', thesis: '', body: '' };

  // Reads the simple front matter that README.md describes, one field per line.
  function parseWriting(text) {
    const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    const data = { ...BLANK_WRITING, body: match ? text.slice(match[0].length).trim() : '' };
    const unreadable = 'This file is written in a way the editor cannot read. Edit it on GitHub instead.';
    const lines = match ? match[1].split(/\r?\n/).filter((line) => line.trim()) : [null];
    lines.forEach((line) => {
      const [, key, value] = /^(title|date|description|question|thesis):\s*(.*?)\s*$/.exec(line) || [];
      if (!key || /^[|>&*!{[]|^[^"'].*\s#/.test(value)) {
        throw new Error(unreadable);
      }
      if (value[0] === '"') {
        try { data[key] = JSON.parse(value); } catch (e) { throw new Error(unreadable); }
      } else if (value[0] === "'") data[key] = value.slice(1, -1).replace(/''/g, "'");
      else data[key] = value;
    });
    return data;
  }

  function formatWriting({ title, date, body, ...optional }) {
    // A JSON string is also a valid quoted YAML string.
    const lines = ['---', `title: ${JSON.stringify(title)}`, `date: ${date}`];
    ['description', 'question', 'thesis'].forEach((key) => {
      if (optional[key]) lines.push(`${key}: ${JSON.stringify(optional[key])}`);
    });
    return `${lines.join('\n')}\n---\n\n${body.trim()}\n`;
  }

  function slugify(title) {
    return title.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase()
      .replace(/</g, ' less than ').replace(/>/g, ' more than ')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function formatDate(date) {
    return new Date(`${date}T12:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function today() {
    const now = new Date();
    return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  // Pieces that are not on the site yet live only in this browser, under new/<time started>.
  const isNew = (path) => path.startsWith('new/');

  function piecesInProgress() {
    const paths = new Set([...notebooks.paths(), ...drafts.paths()].filter(isNew));
    return [...paths].sort().reverse().map((path) => {
      const { data = {} } = drafts.get(path) || {};
      const { question } = notebooks.get(path) || {};
      return { path, url: '#', title: data.title || question || 'Untitled', date: '', dateLabel: 'In progress' };
    });
  }

  /**
   * A piece has two sides. The notebook is for reading and thinking: guess an answer,
   * keep the source's words apart from your own, and record when your mind changes.
   * The page is what gets published. Text crosses over only through "Put on the page".
   */
  async function openWriting(path) {
    const fresh = isNew(path);
    const file = fresh ? {} : await readFile(path);
    const published = fresh ? { ...BLANK_WRITING, date: today() } : parseWriting(file.text);
    const draft = drafts.get(path);
    const data = draft ? { ...published, ...draft.data } : { ...published };
    const notes = {
      question: data.question, answer: data.thesis, before: [], reading: [],
      know: '', unknown: '', choose: '', plain: '', date: '', view: fresh && !draft ? 'notebook' : 'page',
      ...notebooks.get(path),
    };
    // Reading can take weeks: a new piece is dated when it is published, unless a date was chosen.
    if (fresh) data.date = notes.date || today();

    const keepNotes = () => notebooks.set(path, notes);
    let onChange = () => {};
    function keepPage() {
      if (same(data, published)) drafts.clear(path);
      else drafts.set(path, { sha: file.sha, data });
      onChange();
    }

    async function leave(message) {
      await openHomepage(message);
      window.scrollTo(0, 0);
    }

    function show(view) {
      if (notes.view !== view) {
        notes.view = view;
        if (notebooks.get(path)) keepNotes();
      }
      onChange = () => {};
      const bar = view === 'page' ? showPage() : showNotebook();
      window.scrollTo(0, 0);
      return bar;
    }

    const backButton = (getBar) => button('Back', () => getBar().run('Opening…', () => leave()));
    const titleBox = () => {
      const title = el('h1', 'page-title');
      title.append(textBox('Title', data.title, {
        oneLine: true, placeholder: 'Title', onInput(value) { data.title = value; keepPage(); },
      }));
      return title;
    };

    function place(article, bar) {
      const main = document.createElement('main');
      main.append(article);
      root.onclick = root.onkeydown = null;
      root.replaceChildren(main, bar.node);
    }

    /* The notebook side */

    function showNotebook() {
      const article = el('article', 'notebook');
      const bar = createBar(button('Go to the page', () => show('page')), backButton(() => bar));

      const redraw = (focus) => {
        const scroll = window.scrollY;
        showNotebook();
        window.scrollTo(0, scroll);
        const box = focus && root.querySelector(`[data-box="${focus}"]`);
        if (box) box.focus();
      };
      const box = (label, target, key, placeholder, options) => {
        const node = textBox(label, target[key], {
          placeholder, ...options, onInput(value) { target[key] = value; keepNotes(); },
        });
        node.dataset.box = label;
        return node;
      };
      const section = (heading, ...nodes) => {
        const node = el('section', 'notebook-section');
        node.append(elText('h2', heading, 'opening-label'), ...nodes);
        article.append(node);
      };
      const tools = (...buttons) => {
        const node = el('div', 'editor-tools');
        node.append(...buttons);
        return node;
      };
      const toPage = (put) => button('Put on the page', () => {
        if (!put()) return;
        keepPage();
        bar.say('It is on the page.');
      });
      const replaceOnPage = (key, value) => {
        if (!value.trim() || (data[key].trim() && data[key] !== value && !confirm(`Replace the ${key} on the page?`))) return false;
        data[key] = value;
        return true;
      };
      const addToText = (...parts) => {
        const text = parts.map((part) => part.trim()).filter(Boolean).join('\n\n');
        if (!text) return false;
        data.body = data.body.trim() ? `${data.body.trimEnd()}\n\n${text}` : text;
        return true;
      };

      article.append(titleBox());

      const question = el('div', 'opening-question');
      question.append(box('Question', notes, 'question', 'What do I want to find out?', { oneLine: true }));
      section('Question', question, tools(toPage(() => replaceOnPage('question', notes.question))));

      section('My answer, for now',
        box('My answer, for now', notes, 'answer', 'Guess before you read. A wrong guess shows you what the reading changed.'),
        tools(
          toPage(() => replaceOnPage('thesis', notes.answer.replace(/\s*\n\s*/g, ' '))),
          button('I’ve changed my mind', () => {
            if (!notes.answer.trim()) return;
            notes.before.unshift({ text: notes.answer, because: '', date: today() });
            keepNotes();
            redraw('What changed it');
          })
        ));

      if (notes.before.length) {
        section('What I used to think', ...notes.before.map((entry) => {
          const item = el('div', 'note');
          item.append(elText('p', entry.text, 'was'), elText('p', `Until ${formatDate(entry.date)}`, 'hint'),
            box('What changed it', entry, 'because', 'What changed it?'),
            tools(button('Remove', () => {
              if (!confirm('Remove this earlier answer?')) return;
              notes.before.splice(notes.before.indexOf(entry), 1);
              keepNotes();
              redraw();
            }, 'edit-button quiet')));
          return item;
        }));
      }

      section('Reading',
        elText('p', 'Look first for the person who would disagree with you.', 'hint'),
        ...notes.reading.map((entry) => {
          const item = el('div', 'note');
          const theirs = el('blockquote');
          theirs.append(box('Their words', entry, 'theirs', 'Their words, exactly'));
          const where = el('div', 'hint');
          where.append(box('Where', entry, 'where', 'Who, which work, which page', { oneLine: true }));
          item.append(theirs, where,
            box('My words', entry, 'mine', 'My words: what does this do to my answer?'),
            tools(
              toPage(() => {
                const quote = [entry.theirs, entry.where && `— ${entry.where}`].filter((part) => part.trim()).join('\n\n');
                return addToText(entry.theirs.trim() ? quote.replace(/^/gm, '> ') : '', entry.mine);
              }),
              button('Remove', () => {
                if (Object.values(entry).some((text) => text.trim()) && !confirm('Remove this note?')) return;
                notes.reading.splice(notes.reading.indexOf(entry), 1);
                keepNotes();
                redraw();
              })
            ));
          return item;
        }),
        button('Note', () => {
          notes.reading.unshift({ theirs: '', where: '', mine: '' });
          keepNotes();
          redraw('Their words');
        }, 'add'));

      const stand = (label, key, placeholder) => {
        const item = el('div', 'stand');
        item.append(elText('h3', label), box(label, notes, key, placeholder));
        return item;
      };
      section('Where I stand',
        stand('I know', 'know', 'What I could defend to someone who disagrees'),
        stand('I don’t know', 'unknown', 'Where I am tempted to sound sure'),
        stand('I choose anyway', 'choose', 'What I commit to without proof'));

      section('Say it plainly',
        box('Say it plainly', notes, 'plain', 'Close the books. Say it the way you would tell a friend.'),
        tools(toPage(() => addToText(notes.plain))));

      article.append(elText('p',
        'This notebook is private and is never published. It is kept in this browser only, and browsers can clear it: ' +
        'download a copy of anything you would miss.', 'hint'),
        button('Download a copy', () => {
          const link = document.createElement('a');
          link.href = URL.createObjectURL(new Blob([notebookText()], { type: 'text/markdown' }));
          link.download = `${slugify(data.title) || 'notebook'}-notes.md`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        }));

      place(article, bar);
      return bar;
    }

    function notebookText() {
      const quote = (text) => text.trim() && text.trim().replace(/^/gm, '> ');
      return [
        `# ${data.title || 'Untitled'}`,
        '## Question', notes.question,
        '## My answer, for now', notes.answer,
        '## What I used to think', ...notes.before.flatMap((b) => [b.text, `Until ${b.date}. ${b.because}`]),
        '## Reading', ...notes.reading.flatMap((r) => [quote(r.theirs), r.where, r.mine, '---']),
        '## Where I stand', `I know: ${notes.know}`, `I don’t know: ${notes.unknown}`, `I choose anyway: ${notes.choose}`,
        '## Say it plainly', notes.plain,
        '## The page so far', data.description, data.question, data.thesis, data.body,
      ].filter((part) => part.trim()).join('\n\n') + '\n';
    }

    /* The page side */

    function showPage() {
      const publish = button('Publish', () => bar.run('Publishing…', async () => {
        const result = { ...data };
        ['title', 'description', 'question', 'thesis'].forEach((key) => { result[key] = result[key].trim(); });
        if (!result.title || !result.body.trim() || !result.date) throw new Error('Add a title, a date, and some text first.');
        const slug = slugify(result.title);
        if (fresh && !slug) throw new Error('The title needs at least one letter from A to Z or a digit.');
        const target = fresh ? `writings/${slug}.md` : path;
        await writeFile(target, formatWriting(result), file.sha, `${fresh ? 'Publish' : 'Update'} "${result.title}"`);
        drafts.clear(path);
        if (fresh && notebooks.get(path)) {
          notebooks.set(target, notes); // the notebook stays with the piece
          notebooks.clear(path);
        }
        await leave('Published. The site updates in a minute or two.');
      }), 'edit-button primary');
      const discard = button('Discard', () => {
        if (!confirm(fresh ? 'Discard this piece and its notebook?' : 'Discard your unpublished changes to this piece?')) return;
        drafts.clear(path);
        if (fresh) notebooks.clear(path);
        bar.run('Opening…', () => (fresh ? leave() : openWriting(path)));
      });
      const bar = createBar(publish, button('Notebook', () => show('notebook')), backButton(() => bar), discard);
      if (!fresh) bar.node.append(button('Delete', () => {
        if (!confirm('Delete this piece from the site, and its notebook from this browser?')) return;
        bar.run('Deleting…', async () => {
          await github(`/contents/${path}`, { method: 'DELETE', body: { message: `Delete ${path}`, sha: file.sha } });
          drafts.clear(path);
          notebooks.clear(path);
          await leave('Deleted. The site updates in a minute or two.');
        });
      }));

      const address = el('p', 'hint');
      onChange = () => {
        const changed = !same(data, published);
        publish.disabled = !changed;
        discard.disabled = !changed && !(fresh && notebooks.get(path));
        const slug = fresh ? slugify(data.title) : path.slice('writings/'.length, -3);
        address.textContent = slug ? `/writings/${slug}/` : 'The address comes from the title.';
      };
      const box = (label, key, options) => textBox(label, data[key], {
        placeholder: label, ...options, onInput(value) { data[key] = value; keepPage(); },
      });

      const date = Object.assign(el('input', 'in-place page-date'), { type: 'date', value: data.date });
      date.setAttribute('aria-label', 'Date');
      date.addEventListener('input', () => {
        data.date = date.value;
        if (fresh) {
          notes.date = date.value;
          keepNotes();
        }
        keepPage();
      });
      const subtitle = el('div', 'page-subtitle');
      subtitle.append(box('Subtitle (optional)', 'description', { oneLine: true }));
      const opening = el('div', 'opening');
      [['Question', 'question'], ['Thesis', 'thesis']].forEach(([label, key]) => {
        const text = el('div', `opening-${key}`);
        text.append(box(`${label} (optional)`, key, { oneLine: true }));
        opening.append(elText('p', label, 'opening-label'), text);
      });
      const body = el('div', 'writing-prose');
      body.append(box('Write here', 'body'));
      const article = document.createElement('article');
      article.append(titleBox(), subtitle, date, address, opening, createSectionDivider(), body, elText('p',
        'Markdown: *italic*, **bold**, [link](https://…), ## heading, > quote. A blank line starts a new paragraph.', 'hint'));

      place(article, bar);
      onChange();
      return bar;
    }

    show(notes.view).say(draftMessage(draft, file.sha));
    if (fresh && !draft && !notebooks.get(path)) root.querySelector('textarea').focus();
  }

  showSignIn();
})();

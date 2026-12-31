/**
 * Private editor at /edit/ for the collections in render.js: Writings and RL projects.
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
  const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new' +
    '?name=Website+editor&target_name=nicholascpark&contents=write&expires_in=90';

  const root = document.getElementById('root');
  const header = root.querySelector('.site-header');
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
        // Shows this browser the Edit links on the site. It is not the token.
        try { localStorage.setItem('editor', 'yes'); } catch (e) { /* the links stay hidden */ }
        const target = decodeURIComponent(location.hash.slice(1));
        const [, fresh, folder] = /^(new\/)?([a-z-]+)(?:\/[a-z0-9-]+\.md)?$/.exec(target) || [];
        if (folder in COLLECTIONS && (fresh || target.endsWith('.md'))) {
          await openWriting(fresh ? `${target}/${Date.now()}` : target);
        } else await openList();
        history.replaceState(null, '', location.pathname);
        document.documentElement.classList.add('editing');
      } catch (error) {
        token = '';
        status.textContent = error.message;
      }
    });
    root.querySelector('main').replaceChildren(elText('h1', 'Edit', 'page-title'), form);
  }

  /* --- The list of pieces --- */

  async function readPieces(folder) {
    const files = await github(`/contents/${folder}?ref=${BRANCH}`);
    const pieces = await Promise.all(files
      .filter((file) => file.type === 'file' && file.name.endsWith('.md'))
      .map(async ({ name }) => {
        const path = `${folder}/${name}`;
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

  async function openList(message) {
    const lists = await Promise.all(Object.keys(COLLECTIONS).map(async (folder) => (
      { folder, pieces: [...piecesInProgress(folder), ...await readPieces(folder)] })));
    const bar = createBar();
    const main = document.createElement('main');
    const open = (path) => bar.run('Opening…', () => openWriting(path));

    lists.forEach(({ folder, pieces }) => {
      const section = renderPieces(folder, pieces, Infinity);
      section.querySelectorAll('li').forEach((li, i) => {
        const { path } = pieces[i];
        if (!isNew(path) && drafts.get(path)) li.append(elText('p', 'Unpublished changes', 'writing-description'));
        li.querySelector('a').addEventListener('click', (event) => {
          event.preventDefault();
          open(path);
        });
      });
      section.append(button(folder === 'writings' ? 'New piece' : 'New project',
        () => open(`new/${folder}/${Date.now()}`), 'add'));
      if (main.children.length) main.append(createSectionDivider());
      main.append(section);
    });

    root.replaceChildren(header, main, bar.node);
    window.scrollTo(0, 0);
    bar.say(message || 'Click a title to edit it.');
  }

  /* --- Writings --- */

  const BLANK_WRITING = { title: '', date: '', description: '', link: '', question: '', thesis: '', result: '', body: '' };

  // Reads the simple front matter that README.md describes, one field per line.
  function parseWriting(text) {
    const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    const data = { ...BLANK_WRITING, body: match ? text.slice(match[0].length).trim() : '' };
    const unreadable = 'This file is written in a way the editor cannot read. Edit it on GitHub instead.';
    const lines = match ? match[1].split(/\r?\n/).filter((line) => line.trim()) : [null];
    lines.forEach((line) => {
      const [, key, value] = /^(title|date|description|link|question|thesis|result):\s*(.*?)\s*$/.exec(line) || [];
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
    ['description', 'link', 'question', 'thesis', 'result'].forEach((key) => {
      if (optional[key]) lines.push(`${key}: ${JSON.stringify(optional[key])}`);
    });
    return `${lines.join('\n')}\n---\n\n${body.trim()}\n`;
  }

  function slugify(title) {
    return title.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase()
      .replace(/</g, ' less than ').replace(/>/g, ' more than ')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  /** Splits Markdown at blank lines, keeping code blocks whole. */
  function splitBlocks(text) {
    const blocks = [];
    let open = false;
    let fence = '';
    text.split('\n').forEach((line) => {
      const [, mark] = /^[ \0]{0,4}(```|~~~)/.exec(line) || [];
      if (mark && (!fence || fence === mark)) fence = fence ? '' : mark;
      if (!line.trim() && !fence) open = false;
      else if (open) blocks[blocks.length - 1] += `\n${line}`;
      else open = blocks.push(line) > 0;
    });
    return blocks;
  }

  function kindOf(block) {
    if (/^#{1,6}\s/.test(block)) return 'heading';
    return block.startsWith('>') ? 'quote' : 'text';
  }

  function formatDate(date) {
    return new Date(`${date}T12:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function today() {
    const now = new Date();
    return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  // Pieces that are not on the site yet live only in this browser, under new/<folder>/<time started>.
  const isNew = (path) => path.startsWith('new/');

  // The first pieces were kept under new/<time started>; those are writings.
  function folderOf(path) {
    const folder = path.replace(/^new\//, '').split('/')[0];
    return folder in COLLECTIONS ? folder : 'writings';
  }

  function piecesInProgress(folder) {
    const paths = new Set([...notebooks.paths(), ...drafts.paths()]
      .filter((path) => isNew(path) && folderOf(path) === folder));
    const started = (path) => Number(path.split('/').pop());
    return [...paths].sort((a, b) => started(b) - started(a)).map((path) => {
      const { data = {} } = drafts.get(path) || {};
      const { question } = notebooks.get(path) || {};
      return { path, url: '#', title: data.title || question || 'Untitled', date: '', dateLabel: 'In progress' };
    });
  }

  /**
   * A piece has two sides. The notebook is for reading and thinking: guess an answer,
   * keep the source's words apart from your own, and record when your mind changes.
   * The page is what gets published. Text crosses over only through "Put on the page".
   * RL projects have the page side only.
   */
  async function openWriting(path) {
    const fresh = isNew(path);
    const folder = folderOf(path);
    const hasNotebook = folder === 'writings';
    const file = fresh ? {} : await readFile(path);
    const published = fresh ? { ...BLANK_WRITING, date: today() } : parseWriting(file.text);
    const draft = drafts.get(path);
    const data = draft ? { ...published, ...draft.data } : { ...published };
    const notes = {
      question: data.question, answer: data.thesis, before: [], reading: [],
      know: '', unknown: '', choose: '', plain: '', date: '', view: hasNotebook && fresh && !draft ? 'notebook' : 'page',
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
      await openList(message);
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

    /** The text as blocks that can be inserted, moved, and deleted where they stand. */
    function blockEditor() {
      const node = el('div', 'writing-prose blocks');
      const blocks = splitBlocks(data.body);
      if (!blocks.length) blocks.push('');
      let deleted = null;

      const save = () => {
        data.body = blocks.filter((block) => block.trim()).join('\n\n');
        keepPage();
      };
      const redraw = (index, caret) => {
        save();
        draw();
        const target = node.querySelectorAll('textarea')[Math.min(index, blocks.length - 1)];
        target.focus();
        target.setSelectionRange(caret ?? target.value.length, caret ?? target.value.length);
        // Clear of the bar along the bottom, tools included.
        if (target.parentNode.getBoundingClientRect().bottom > window.innerHeight - 90) {
          target.parentNode.scrollIntoView({ block: 'center' });
        }
      };
      const move = (from, to) => {
        deleted = null;
        blocks.splice(to, 0, ...blocks.splice(from, 1));
        redraw(to);
      };
      const insert = (index, text) => {
        deleted = null;
        blocks.splice(index, 0, text);
        redraw(index);
      };

      function drawBlock(text, i) {
        const item = el('div', `block ${kindOf(text)}`);
        const area = textBox('Text', text, {
          placeholder: blocks.length === 1 ? 'Write here' : 'Text',
          onInput(value) {
            if (area.replaced) return; // late events from a box that was split
            // A blank line starts a new block. \0 marks where the cursor is.
            const at = area.selectionStart;
            const parts = splitBlocks(`${value.slice(0, at)}\0${value.slice(at)}`);
            const current = parts.findIndex((part) => part.includes('\0'));
            const caret = parts[current].indexOf('\0');
            parts[current] = parts[current].replace('\0', '');
            if (parts.length > 1) {
              area.replaced = true;
              deleted = null;
              blocks.splice(i, 1, ...parts);
              redraw(i + current, caret);
              return;
            }
            blocks[i] = value;
            item.className = `block ${kindOf(value)}`;
            save();
          },
        });
        area.addEventListener('keydown', (event) => {
          if (event.key !== 'Backspace' || i === 0 || area.selectionStart || area.selectionEnd) return;
          event.preventDefault();
          deleted = null;
          const caret = blocks[i - 1].length;
          blocks.splice(i - 1, 2, blocks[i - 1] + blocks[i]);
          redraw(i - 1, caret);
        });

        const tools = el('div', 'block-tools');
        // Keep the cursor in the text, so the tools stay while they are clicked.
        tools.addEventListener('mousedown', (event) => event.preventDefault());
        const up = button('Up', () => move(i, i - 1));
        const down = button('Down', () => move(i, i + 1));
        up.disabled = i === 0;
        down.disabled = i === blocks.length - 1;
        tools.append(
          button('Text', () => insert(i + 1, ''), 'add'),
          button('Heading', () => insert(i + 1, '## '), 'add'),
          button('Quote', () => insert(i + 1, '> '), 'add'),
          up, down,
          button('Delete text', () => {
            deleted = { index: i, text: blocks[i] };
            blocks.splice(i, 1);
            if (!blocks.length) blocks.push('');
            redraw(Math.max(i - 1, 0));
          })
        );
        item.append(area, tools);
        return item;
      }

      function draw() {
        node.replaceChildren(...blocks.map(drawBlock));
        if (!deleted || !deleted.text.trim()) return;
        const { index, text } = deleted;
        const undo = button('Undo delete', () => {
          if (blocks.length === 1 && !blocks[0].trim()) blocks.pop();
          insert(index, text);
        }, 'edit-button undo');
        node.insertBefore(undo, node.children[index] || null);
      }

      draw();
      return node;
    }

    function showPage() {
      const publish = button('Publish', () => bar.run('Publishing…', async () => {
        const result = { ...data };
        Object.keys(result).filter((key) => key !== 'body').forEach((key) => { result[key] = result[key].trim(); });
        if (!result.title || !result.body.trim() || !result.date) throw new Error('Add a title, a date, and some text first.');
        if (result.link && !/^https?:\/\/\S+$/.test(result.link)) throw new Error('The link needs to start with https://.');
        const slug = slugify(result.title);
        if (fresh && !slug) throw new Error('The title needs at least one letter from A to Z or a digit.');
        const target = fresh ? `${folder}/${slug}.md` : path;
        await writeFile(target, formatWriting(result), file.sha, `${fresh ? 'Publish' : 'Update'} "${result.title}"`);
        drafts.clear(path);
        if (fresh && notebooks.get(path)) {
          notebooks.set(target, notes); // the notebook stays with the piece
          notebooks.clear(path);
        }
        await leave('Published. The site updates in a minute or two.');
      }), 'edit-button primary');
      const discard = button('Discard', () => {
        if (!confirm(fresh ? `Discard this ${hasNotebook ? 'piece and its notebook' : 'project'}?` : 'Discard your unpublished changes to this piece?')) return;
        drafts.clear(path);
        if (fresh) notebooks.clear(path);
        bar.run('Opening…', () => (fresh ? leave() : openWriting(path)));
      });
      const bar = createBar(publish, ...(hasNotebook ? [button('Notebook', () => show('notebook'))] : []),
        backButton(() => bar), discard);
      if (!fresh) bar.node.append(button('Delete', () => {
        if (!confirm(hasNotebook ? 'Delete this piece from the site, and its notebook from this browser?' : 'Delete this project from the site?')) return;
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
        const slug = fresh ? slugify(data.title) : path.slice(folder.length + 1, -3);
        address.textContent = slug ? `/${folder}/${slug}/` : 'The address comes from the title.';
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
      const last = hasNotebook ? ['Thesis', 'thesis'] : ['Result', 'result'];
      [['Question', 'question'], last].forEach(([label, key]) => {
        const text = el('div', key === 'question' ? 'opening-question' : 'opening-thesis');
        text.append(box(`${label} (optional)`, key, { oneLine: true }));
        opening.append(elText('p', label, 'opening-label'), text);
      });
      const body = blockEditor();
      const article = document.createElement('article');
      const link = el('div', 'page-link');
      if (!hasNotebook) link.append(box('Link to the code or demo (optional)', 'link', { oneLine: true }));
      article.append(titleBox(), subtitle, date, address, link, opening, createSectionDivider(), body, elText('p',
        'Markdown: *italic*, **bold**, [link](https://…), ## heading, > quote. Press Enter twice to start a new block.', 'hint'));

      place(article, bar);
      onChange();
      return bar;
    }

    show(notes.view).say(draftMessage(draft, file.sha));
    if (fresh && !draft && !notebooks.get(path)) root.querySelector('textarea').focus();
  }

  showSignIn();
})();

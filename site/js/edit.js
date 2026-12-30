/**
 * Private editor at /edit/. The page itself is public, like every file here;
 * GitHub decides who can publish. Saving commits to the repository with the
 * owner's access token, and GitHub refuses anyone without write access.
 *
 * The token stays in this variable: it is never stored, so no other page or
 * script on the site can read it. The browser's password manager can fill it in.
 * Unpublished text is kept in this browser until it is published or discarded.
 */
(function () {
  const REPO = 'nicholascpark/nicholascpark.github.io';
  const BRANCH = 'main';
  const PROFILE = 'site/profile.json';
  const NEW_WRITING = 'writings/(new)';
  const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new' +
    '?name=Website+editor&target_name=nicholascpark&contents=write&expires_in=90';

  const editor = document.getElementById('editor');
  let token = '';
  let unkept = false; // text that could not be kept in this browser

  window.addEventListener('beforeunload', (event) => { if (unkept) event.preventDefault(); });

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
      409: 'The published version changed after you opened this. Go back and open it again; your text is kept.',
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

  const drafts = {
    get(path) {
      try { return JSON.parse(localStorage.getItem(`draft:${path}`)); } catch (e) { return null; }
    },
    set(path, value) {
      try { localStorage.setItem(`draft:${path}`, JSON.stringify(value)); } catch (e) { return false; }
      return true;
    },
    clear(path) {
      try { localStorage.removeItem(`draft:${path}`); } catch (e) { /* storage blocked */ }
    },
  };

  /* --- Page pieces --- */

  function show(title, ...nodes) {
    unkept = false;
    editor.replaceChildren(elText('h1', title, 'page-title'), ...nodes);
    window.scrollTo(0, 0);
  }

  function button(label, onClick, className) {
    const node = elText('button', label, className);
    node.type = onClick ? 'button' : 'submit';
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }

  function field(label, value, options = {}) {
    const wrapper = elText('label', label);
    const input = document.createElement(options.multiline ? 'textarea' : 'input');
    input.value = value;
    input.required = !options.optional;
    Object.assign(input, options.attributes);
    wrapper.appendChild(input);
    return { node: wrapper, input };
  }

  function statusLine() {
    const node = el('p', 'status');
    node.setAttribute('role', 'status');
    return node;
  }

  // Runs one action at a time and shows its failure beside the button.
  async function run(form, status, busy, action) {
    const buttons = [...form.querySelectorAll('button')].filter((b) => !b.disabled);
    buttons.forEach((b) => { b.disabled = true; });
    status.textContent = busy;
    try {
      await action();
    } catch (error) {
      status.textContent = error.message;
    }
    buttons.forEach((b) => { b.disabled = false; });
  }

  /* --- Sign in --- */

  function showSignIn() {
    const form = el('form');
    // Gives password managers an account name to save the token under.
    const user = field('Account', REPO.split('/')[0], { attributes: { autocomplete: 'username', readOnly: true } });
    const key = field('GitHub access token', '', {
      attributes: { type: 'password', autocomplete: 'current-password' },
    });
    const status = statusLine();
    const hint = el('p', 'hint');
    const link = elText('a', 'Create a token on GitHub');
    link.href = TOKEN_PAGE;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    hint.append('No token yet? ', link,
      `. Choose “Only select repositories”, pick ${REPO.split('/')[1]}, and check that Contents is “Read and write”. ` +
      'Let your browser save it as a password; this page does not keep it.');

    form.append(user.node, key.node, button('Sign in', null, 'primary'), status, hint);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      run(form, status, 'Signing in…', async () => {
        token = key.input.value.trim();
        try {
          const repo = await github('');
          if (!repo.permissions || !repo.permissions.push) {
            throw new Error('This GitHub account cannot edit this site.');
          }
          await showHome();
        } catch (error) {
          token = '';
          throw error;
        }
      });
    });
    show('Edit', form);
  }

  /* --- What to edit --- */

  async function showHome(message) {
    const files = await github(`/contents/writings?ref=${BRANCH}`);
    const names = files.filter((f) => f.type === 'file' && f.name.endsWith('.md')).map((f) => f.name);
    const status = statusLine();
    status.textContent = message || '';
    const choices = el('div', 'choices');
    const open = (action) => () => run(choices, status, 'Opening…', action);

    const draftNote = (path) => (drafts.get(path) ? ' (unpublished changes)' : '');
    choices.append(
      button(`Homepage${draftNote(PROFILE)}`, open(showProfile)),
      elText('h2', 'Writings'),
      button(`New piece${draftNote(NEW_WRITING)}`, open(() => showWriting()), 'primary')
    );
    names.forEach((name) => {
      const path = `writings/${name}`;
      choices.append(button(name.slice(0, -3) + draftNote(path), open(() => showWriting(path))));
    });
    show('Edit', status, choices);
  }

  /**
   * Shared frame for both forms: publish, go back, discard, and draft keeping.
   * read() returns the current form as data; publish(data) commits it.
   */
  function showForm(title, { path, sha, draft, nodes, read, publish, reopen, remove }) {
    const form = el('form');
    const status = statusLine();
    const bar = el('div', 'actions publish-bar');
    const discard = button('Discard', () => {
      if (!confirm('Discard your unpublished changes?')) return;
      drafts.clear(path);
      run(form, status, 'Opening…', reopen);
    });
    discard.disabled = !draft;
    bar.append(
      button('Publish', null, 'primary'),
      button('Back', () => run(form, status, 'Opening…', () => showHome())),
      discard
    );
    if (remove) bar.append(button('Delete', () => {
      if (!confirm('Delete this piece from the site?')) return;
      run(form, status, 'Deleting…', async () => {
        await remove();
        drafts.clear(path);
        await showHome('Deleted. The site updates in a minute or two.');
      });
    }));
    bar.append(status);

    const changed = () => {
      discard.disabled = false;
      unkept = !drafts.set(path, { sha, data: read() });
    };
    // Enter in a one-line field must not publish by accident.
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault();
    });
    form.addEventListener('input', changed);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      run(form, status, 'Publishing…', async () => {
        await publish(read());
        drafts.clear(path);
        await showHome('Published. The site updates in a minute or two.');
      });
    });

    if (draft) {
      status.textContent = draft.sha === sha
        ? 'Your unpublished changes are back.'
        : 'Your unpublished changes are back, but the published version has changed since. Publishing replaces it.';
    }
    form.append(...nodes(changed), bar);
    show(title, form);
  }

  /* --- Homepage --- */

  const LINK = { pattern: '(https?://|/).+', title: 'Start with https://' };

  // The fields of the form, following site/profile.json. The name and the search
  // description are left out because index.html repeats them.
  const PROFILE_FIELDS = [
    { key: ['tagline'], label: 'Tagline' },
    { key: ['about'], label: 'About', list: { '': { label: 'Paragraph', multiline: true } } },
    {
      key: ['projects', 'featured'], label: 'Selected Work', list: {
        name: { label: 'Name' },
        url: { label: 'Link', attributes: LINK },
        tagline: { label: 'Description', multiline: true },
      },
    },
    {
      key: ['interests'], label: 'Interests', list: {
        name: { label: 'Name' },
        description: { label: 'Description', multiline: true },
      },
    },
    { key: ['links', 'github'], label: 'GitHub link', attributes: LINK },
    { key: ['links', 'linkedin'], label: 'LinkedIn link', attributes: LINK },
    { key: ['links', 'email'], label: 'Email (blank hides it)', optional: true, attributes: { type: 'email' } },
    { key: ['links', 'academy'], label: 'RL Academy link (blank hides it)', optional: true, attributes: LINK },
    {
      key: ['ventures'], label: 'Venture (the header links to the first)', list: {
        name: { label: 'Name' },
        url: { label: 'Link', attributes: LINK },
      },
    },
  ];

  function listField({ label, list }, values, changed) {
    const set = el('fieldset');
    set.appendChild(elText('legend', label));
    const add = button('Add', () => { set.insertBefore(item(), add); changed(); });
    const readers = new Map();

    function item(value) {
      const row = el('div', 'item');
      const inputs = Object.entries(list).map(([key, spec]) => {
        const f = field(spec.label, value === undefined ? '' : (key ? value[key] : value), spec);
        row.appendChild(f.node);
        return [key, f.input];
      });
      readers.set(row, () => ('' in list
        ? inputs[0][1].value.trim()
        : Object.fromEntries(inputs.map(([key, input]) => [key, input.value.trim()]))));
      const actions = el('div', 'actions');
      actions.append(
        button('Move up', () => {
          if (!row.previousElementSibling.matches('.item')) return;
          row.previousElementSibling.before(row);
          changed();
        }),
        button('Remove', () => { row.remove(); changed(); })
      );
      row.appendChild(actions);
      return row;
    }

    values.forEach((value) => set.appendChild(item(value)));
    set.appendChild(add);
    return { node: set, read: () => [...set.querySelectorAll('.item')].map((row) => readers.get(row)()) };
  }

  async function showProfile() {
    const file = await readFile(PROFILE);
    const draft = drafts.get(PROFILE);
    const original = JSON.parse(file.text);
    const data = draft ? draft.data : original;
    const readers = [];

    showForm('Homepage', {
      path: PROFILE,
      sha: file.sha,
      draft,
      reopen: showProfile,
      nodes: (changed) => PROFILE_FIELDS.map((spec) => {
        const value = spec.key.reduce((part, key) => (part || {})[key], data);
        if (spec.list) {
          const f = listField(spec, value || [], changed);
          readers.push([spec.key, f.read]);
          return f.node;
        }
        const f = field(spec.label, value || '', spec);
        readers.push([spec.key, () => f.input.value.trim()]);
        return f.node;
      }),
      read() {
        const result = structuredClone(original);
        readers.forEach(([key, read]) => {
          const parent = key.slice(0, -1).reduce((part, k) => part[k], result);
          parent[key[key.length - 1]] = read();
        });
        return result;
      },
      publish: (result) => writeFile(
        PROFILE, JSON.stringify(result, null, 2) + '\n', file.sha, 'Update homepage text'
      ),
    });
  }

  /* --- Writings --- */

  // Reads the simple front matter that README.md describes, one field per line.
  function parseWriting(text) {
    const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    const data = { title: '', date: '', description: '', body: match ? text.slice(match[0].length).trim() : '' };
    const unreadable = 'This file is written in a way the editor cannot read. Edit it on GitHub instead.';
    const lines = match ? match[1].split(/\r?\n/).filter((line) => line.trim()) : [null];
    lines.forEach((line) => {
      const [, key, value] = /^(title|date|description):\s*(.*?)\s*$/.exec(line) || [];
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

  function formatWriting({ title, date, description, body }) {
    // A JSON string is also a valid quoted YAML string.
    const lines = ['---', `title: ${JSON.stringify(title)}`, `date: ${date}`];
    if (description) lines.push(`description: ${JSON.stringify(description)}`);
    return `${lines.join('\n')}\n---\n\n${body.trim()}\n`;
  }

  function slugify(title) {
    return title.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function today() {
    const now = new Date();
    return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  async function showWriting(path) {
    const file = path ? await readFile(path) : { path: NEW_WRITING };
    const draft = drafts.get(file.path);
    const data = draft ? draft.data
      : path ? parseWriting(file.text) : { title: '', date: today(), description: '', body: '' };

    const title = field('Title', data.title);
    const date = field('Date', data.date, { attributes: { type: 'date' } });
    const description = field('One-line summary (optional)', data.description, { optional: true });
    const body = field('Text', data.body, { multiline: true });
    body.input.classList.add('essay');
    const address = el('p', 'hint');
    const showAddress = () => {
      const slug = path ? path.slice('writings/'.length, -3) : slugify(title.input.value);
      address.textContent = slug ? `Address: /writings/${slug}/` : 'The address comes from the title.';
    };
    title.input.addEventListener('input', showAddress);
    showAddress();

    showForm(path ? 'Edit piece' : 'New piece', {
      path: file.path,
      sha: file.sha,
      draft,
      reopen: () => showWriting(path),
      nodes: () => [title.node, address, date.node, description.node, body.node,
        elText('p', 'Markdown: *italic*, **bold**, [link](https://…), ## heading, > quote. ' +
          'Unpublished text is kept in this browser only.', 'hint')],
      read: () => ({
        title: title.input.value.trim(),
        date: date.input.value,
        description: description.input.value.trim(),
        body: body.input.value,
      }),
      async publish(result) {
        const slug = slugify(result.title);
        if (!path && !slug) throw new Error('The title needs at least one letter from A to Z or a digit.');
        if (!result.title || !result.body.trim()) throw new Error('Add a title and some text first.');
        await writeFile(path || `writings/${slug}.md`, formatWriting(result), file.sha,
          `${path ? 'Update' : 'Publish'} "${result.title}"`);
      },
      remove: path && (() => github(`/contents/${path}`, {
        method: 'DELETE', body: { message: `Delete ${path}`, sha: file.sha },
      })),
    });
  }

  showSignIn();
})();

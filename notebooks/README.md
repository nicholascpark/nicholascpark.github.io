# The notebooks

RL Academy, Writings, and RL Environments & Projects: three notebooks on the same pages and
the same editor. Everyone can read them. Only the owner can change them, and GitHub enforces that.

## Writing

Press Edit (or `e`) on a notebook page and sign in with a key. Then click any text to change it.
`+` adds an entry, a thought, a paragraph, a heading, a quote, a formula, or a note. Undo is `⌘Z`.

- A **thought** is only for the owner. Turn it into text when it is ready.
- An entry is public once it has text. A new concept in RL Academy is public once it has a formula.
- A change is saved to GitHub at once and is on the site about a minute later. Without a
  connection it is kept in the browser until it can be saved.

## The key

A fine-grained GitHub token for only `nicholascpark.github.io` and `notebooks-private`, with
Contents: read and write. The sign-in form links to the page that makes one. The key is forgotten when
the tab closes; a password manager can fill it in. If it leaks, revoke it on GitHub under
Settings → Developer settings.

## Where the text is

`content/` holds what is public: one Markdown file per entry, and the order of the entries in
`writings.yaml` and `rl-projects.yaml`. RL Academy keeps its map, concepts, equations, examples and
symbols in `content/rl-academy/`. A file with anything unfinished in it is kept whole in the private
repository, under the same name, and its public version here leaves that out (`src/private.mjs`).

In an entry, a quote that starts with `[!NOTE]` stands in the margin, and one that starts with
`[!THOUGHT]` is a thought.

## Code

- `src/entries/`, `src/academy/`: the two kinds of notebook. Each reads its files, draws its pages as
  HTML, and turns an edit into a change to a file.
- `src/notebooks.mjs`, `src/page.mjs`: what all pages share.
- `src/client/site.js`: theme, search and symbols, for everyone.
- `src/editor/`: signing in, editing on the page, and saving to GitHub. Loaded only on Edit.

```bash
npm ci
npm test
npm run check    # arithmetic, symbols and citations in RL Academy
npm run build    # the whole site, in dist/site
npm run test:browser   # the built site on a computer and a phone, with a stand-in for GitHub; needs Playwright
```

# The notebooks

RL Academy, Writings, and RL Environments & Projects: three notebooks on the same pages and
the same editor. Everyone can read them. Only the owner can change them, and GitHub enforces that.

## Writing

Press Edit (or `e`) on a notebook page and sign in with a key. Then click any text to change it.
Undo is `⌘Z`. An entry has two places to type:

- **Write here**: the text. A new paragraph is an empty line; `# heading`, `> quote`, `$math$` and
  `$$formula$$` are typed as such.
- **Private notes**: beside the text, or below it on a phone. They are never published. A note can be
  moved to the text, and text to the notes.

What is public:

- An **entry** is only for the owner until Publish is pressed. Later changes wait for "Publish changes".
  Unpublish takes it off the site; the public repository's history still has it.
- Only the title, the subtitle and the text are published.
- **RL Academy** has no Publish: a change to a public concept is on the site about a minute later.
  A new concept is public once it has a formula.
- Every change is saved to GitHub at once. Without a connection it is kept in the browser until
  it can be saved.

## The key

A fine-grained GitHub token for only `nicholascpark.github.io` and `notebooks-private`, with
Contents: read and write. The sign-in form links to the page that makes one. The key is forgotten when
the tab closes; a password manager can fill it in. If it leaks, revoke it on GitHub under
Settings → Developer settings.

## Where the text is

`content/` holds what is public: one Markdown file per published entry, and their order in
`writings.yaml` and `rl-projects.yaml`. The private repository holds every entry as it is being
written. RL Academy is in `content/rl-academy/`; only its thoughts and unfinished concepts are in the
private repository (`src/private.mjs`).

In an entry, a quote that starts with `[!THOUGHT]` is a private note.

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

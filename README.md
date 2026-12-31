# Nicholas C. Park

The public website and private professional artifacts have separate sources.
Public content lives in `site/profile.json`. The complete profile, resume, and
writing drafts are excluded from this public repository.

## Sources and rendering

| Path | Purpose | Published? |
|------|---------|------------|
| `site/profile.json` | Manually curated website content | Yes |
| `site/js/render.js`, `site/css/`, `index.html` | Website rendering and design | Yes |
| `writings/*.md` | Essays and thoughts, one Markdown file each | Yes |
| `rl-projects/*.md` | RL environments and projects, one Markdown file each | Yes |
| `writings/` and `rl-projects/`: `*/index.html`, `index.*` | Pages built from those files | Yes |
| `scripts/build_writings.py`, `templates/writing.html.j2` | Page builder and template | Yes |
| `edit/`, `site/js/edit.js`, `site/css/edit.css` | Private editor; GitHub decides who can publish | Yes |
| `rl-academy/` | Built public copy of the RL notebook (math only) | Yes |
| `nicholas.yaml` | Private resume and professional profile source | No |
| `identity/positioning.md` | Optional private writing strategy | No |
| `outputs/` | Generated resume, bios, and writing drafts | No |
| `templates/resume.tex.j2`, `latex/TLCresume.sty` | Reusable resume presentation | Yes |
| `scripts/resume_builder.py` | Resume build procedure | Yes |
| `generate.py` | Explicit local artifact generation | Yes |

There is no automatic synchronization from the private profile to the public
website. `generate.py --only site-content` produces an ignored local draft, not
live website content. Review any text before manually copying it into the public
JSON. Historical architecture notes describing automatic publication are obsolete;
this workflow is the current source of truth.

## Editing in the browser

Open `/edit/` on the live site and sign in. It lists Writings and RL Environments &
Projects: open a piece to change it in place or delete it, or start a new one.
Publishing commits to `main` through GitHub, and the site updates a minute or two
later. The homepage's own text is changed in `site/profile.json` instead.

The page can be opened by anyone, but it does nothing without a GitHub access token
that can write to this repository. Create a fine-grained token limited to this
repository with only `Contents: Read and write`, and let the browser save it as a
password. The page keeps it in memory only and can contact only GitHub. If it leaks,
revoke it in GitHub under Settings → Developer settings.

Each piece of writing has two sides. The notebook holds the question, a first answer, earlier
answers and what changed them, notes from reading, and what is known, unknown, and
chosen anyway. The page is what gets published. Text moves from the notebook to the
page only through "Put on the page", and the notebook is never sent to GitHub.
RL projects have the page side only.

On the page, text is edited in blocks that can be inserted, moved, and deleted. After
the first sign-in, that browser also shows Edit and New links on the site itself.

Notebooks and unpublished text stay in that browser, not in the repository. Browsers
can clear them (Safari may after a week without a visit), so download a copy of any
notebook worth keeping. Images are added in the repository instead.

## Website updates

1. Edit `site/profile.json` for public wording, links, interests, and projects.
   If `description` changes, copy it into the `<meta>` tags in `index.html` too:
   link previews read only the HTML. `site/preview.jpg` is the image they show.
2. Preview the website locally and check desktop and mobile layouts.
3. Run `python3 scripts/check_public_data.py`, inspect the staged diff, then commit.

`rl-academy/` is generated from a separate private notebook, which leaves out
personal notes. Do not edit it here: rebuild it there with
`npm run public -- <this folder>`, then commit the result.

Keep content in the public JSON and presentation behavior in code. The JSON uses
an explicit field allowlist; it does not contain employment history, work dates,
resume sections, phone numbers, or private positioning notes. CI checks the tracked
file boundary, public JSON structure, copied profile notes, and phone examples
without generating or publishing private content. Use fictional organizations and phone
examples in the reserved 555-0100–0199 range in code, tests, and documentation.
The old post-commit generation hook is disabled.

`.gitignore` prevents ordinary additions but does not remove previously tracked
files or erase Git history. Private files must also be untracked. Removing an
accidentally published file requires a separate history and hosting cleanup.

## Essays and thoughts

Each piece is one Markdown file in `writings/`. The file name becomes the address:
`writings/on-attention.md` is published at `/writings/on-attention/`.

```markdown
---
title: On attention
date: 2026-01-31
description: Optional subtitle, also shown in lists and link previews.
question: Optional question the essay answers.
thesis: Optional answer in a few sentences.
---

The text starts here.
```

RL environments and projects work the same way in `rl-projects/`, published under
`/rl-projects/`. They can also have `link:` (the code or a demo) and `result:` (what
came of it), shown at the top of the page.

1. Write the draft in ignored `outputs/`. Everything in `writings/` is public once
   pushed, the Markdown files included.
2. Move it to `writings/` and run `python3 scripts/build_writings.py`
   (needs `pip install -r requirements.txt`).
3. Preview with `python3 -m http.server`, then commit the Markdown file and the
   built pages together. CI fails on other branches if they do not match; on `main`
   it rebuilds and commits them, which is how pieces from `/edit/` get their pages.

The homepage lists the five latest pieces and `/writings/` lists all of them. The question and thesis open the page, above the text.
Quote a field that contains a colon or starts with a quotation mark. Footnotes, tables,
code blocks, and quotes work; LaTeX math does not. Put images in `writings/<name>/`
and reference them by file name, for example `![A diagram](diagram.png)`. Renaming
a file changes its address and breaks existing links to it.

After changing the template, the site name, or the `?v=` versions in `index.html`,
run the builder again.

## Local resume updates

Restore your private `nicholas.yaml` into a fresh checkout from a separate private
repository or local backup. An ignored symlink to that private checkout also works,
so edits update one canonical source. Commit and push profile changes from the
private repository; public renderer commits do not back up the profile.
Optional personal writing strategy can be restored to ignored
`identity/positioning.md` from a private backup. Generation also works without it.
It is intentionally absent from the public repository. Install Python
dependencies with `pip install -r requirements.txt`; PDF generation also needs
`pdflatex` and the fonts/packages referenced by the LaTeX style.

Edit `nicholas.yaml` for resume wording, dates, project order, and skill categories.
The keys in `skills` are the displayed category labels, in display order. Work
project highlights and research descriptions support selective bold text using
paired `**` markers, for example `"**Evaluation:** Measured error on held-out data."`.
Quote YAML strings that start with `**`. Other Markdown, HTML, and raw LaTeX are
not interpreted in these fields; unmatched `**` markers remain literal.

Generate both LaTeX and PDF with:

```bash
PYTHONDONTWRITEBYTECODE=1 python3 generate.py --only resume
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -v
```

Do not edit `outputs/resume.tex` directly. Keep all organizations in one continuous
Work Experience section. Set `resume_section_order` in the private YAML to order
sections using the keys `education`, `work`, `skills`, `research`, and `exams`.
Without that key, sections appear in the order listed here. An omitted section
does not render; its data stays in the YAML. For example,
`resume_section_order: [skills, work, education, research]` puts skills first and
hides exams. Add `exams` back to the list to show them again.

Routine content updates should not change the template or builder. Renderer
changes should fix general layout or build defects, without special cases for a
company or a resume revision.

The builder compiles in an isolated directory and replaces the PDF only after two
successful passes. Failed builds preserve the previous PDF and retain diagnostics
in the reported build directory. Before delivering a revision, render every page
with `pdftoppm` and check readability, page transitions, and text extraction against
the YAML. A successful compilation alone does not establish a correct layout.

## Local writing drafts

These commands read the private profile and write ignored files under `outputs/`.
They are never run automatically by Git hooks or CI.

```bash
python3 generate.py --only site-content         # local About-section draft
python3 generate.py --only bio-short,bio-long   # local bio drafts
python3 generate.py --only linkedin-about      # local LinkedIn draft
python3 generate.py --dry-run                  # placeholders, no LLM calls
```

LLM generation uses the Claude Code CLI if installed, then `ANTHROPIC_API_KEY`,
then `OPENAI_API_KEY`. Override selection with `--provider` or `GENERATE_PROVIDER`.
The optional `ANTHROPIC_MODEL` and `OPENAI_MODEL` variables select models. Running
an LLM draft command sends its source text to the selected provider. Resume
rendering does not use an LLM.

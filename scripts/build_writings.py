#!/usr/bin/env python3
"""Build the public pages of each collection: <folder>/<slug>.md → <folder>/<slug>/index.html.

Also writes each folder's archive page and index.json, which the homepage lists.
Everything in these folders is public. Keep drafts in the ignored outputs/ folder.
"""

import argparse
import datetime
import html
import json
from pathlib import Path
import re
import sys

import jinja2
import markdown
import yaml

ROOT = Path(__file__).resolve().parents[1]
FRONT_MATTER = re.compile(r"\A---\s*\n(.*?)\n---\s*(?:\n|\Z)", re.DOTALL)
SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
TEXT_FIELDS = ("title", "description", "question", "thesis", "result")
FIELDS = {"date", "link", *TEXT_FIELDS}
# Folder → page title and description. site/js/render.js holds the same titles.
COLLECTIONS = {
    "writings": ("Writings", "Essays and thoughts"),
    "rl-projects": ("RL Environments & Projects", "Reinforcement learning environments and projects"),
}


def parse_writing(slug, text, folder="writings"):
    """Read one Markdown source, rejecting mistakes that would publish badly."""
    if not SLUG.fullmatch(slug):
        raise ValueError(f"{slug}.md: name the file with lowercase letters, digits and hyphens")
    match = FRONT_MATTER.match(text)
    meta = yaml.safe_load(match.group(1)) if match else None
    if not isinstance(meta, dict):
        raise ValueError(f"{slug}.md: start the file with a --- block holding title and date")
    if unknown := set(meta) - FIELDS:
        raise ValueError(f"{slug}.md: unknown fields: {', '.join(sorted(map(str, unknown)))}")
    if not meta.get("title"):
        raise ValueError(f"{slug}.md: title is missing")
    date = meta.get("date")
    if type(date) is not datetime.date:
        raise ValueError(f"{slug}.md: date must look like 2026-01-31")
    link = str(meta.get("link") or "").strip()
    if link and not re.fullmatch(r"https?://\S+", link):
        raise ValueError(f"{slug}.md: link must start with https://")
    body = markdown.markdown(
        text[match.end():], extensions=["extra", "sane_lists", "smarty"], output_format="html"
    )
    if not body:
        raise ValueError(f"{slug}.md: there is no text below the --- block")
    texts = {key: typeset(str(meta.get(key) or "").strip()) for key in TEXT_FIELDS}
    return {
        **texts,
        "slug": slug,
        "url": f"/{folder}/{slug}/",
        "link": link,
        "date": date.isoformat(),
        "dateLabel": f"{date:%B} {date.day}, {date.year}",
        "summary": texts["description"] or first_words(body),
        "body": body,
    }


def typeset(text):
    """Curly quotes, as the smarty extension gives the body, and a dash for a spaced hyphen."""
    text = text.replace(" - ", " \u2013 ")
    text = re.sub(r"(^|[\s(\[\u2014\u201c])'", "\\1\u2018", text).replace("'", "\u2019")
    return re.sub(r'(^|[\s(\[\u2014\u2018])"', "\\1\u201c", text).replace('"', "\u201d")


def first_words(body, limit=160):
    """Plain opening text, for link previews of a piece without a description."""
    paragraph = re.search(r"<p>(.*?)</p>", body, re.DOTALL)
    text = re.sub(r"<sup.*?</sup>|<[^>]+>", "", paragraph.group(1) if paragraph else "")
    text = " ".join(html.unescape(text).split())
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0] + "…"


def render_all(root=ROOT):
    """Return every generated file as {path relative to root: text}."""
    env = jinja2.Environment(
        loader=jinja2.FileSystemLoader(root / "templates"), autoescape=True,
        trim_blocks=True, lstrip_blocks=True, keep_trailing_newline=True,
        undefined=jinja2.StrictUndefined,
    )
    template = env.get_template("writing.html.j2")
    homepage = (root / "index.html").read_text(encoding="utf-8")
    shared = {
        "name": json.loads((root / "site/profile.json").read_text(encoding="utf-8"))["name"],
        "base_url": yaml.safe_load((root / "site.config.yaml").read_text())["hosting"]["base_url"],
        # Follow the homepage's cache-busting versions for the shared files.
        "css": "/" + re.search(r"site/css/style\.css[^\"]*", homepage).group(),
        "js": "/" + re.search(r"site/js/render\.js[^\"]*", homepage).group(),
    }
    files = {}
    for folder, (title, about) in COLLECTIONS.items():
        pieces = [parse_writing(p.stem, p.read_text(encoding="utf-8"), folder)
                  for p in sorted((root / folder).glob("*.md"))]
        pieces.sort(key=lambda piece: piece["date"], reverse=True)

        public = ("url", "title", "date", "dateLabel", "description")
        listing = [{key: piece[key] for key in public} for piece in pieces]
        files[f"{folder}/index.json"] = json.dumps(listing, ensure_ascii=False, indent=2) + "\n"
        if not pieces:
            continue
        page = {**shared, "folder": folder, "collection": title, "about": about}
        files[f"{folder}/index.html"] = template.render(page, writing=None, writings=pieces)
        for piece in pieces:
            files[f"{folder}/{piece['slug']}/index.html"] = template.render(page, writing=piece)
    return files


def stale_pages(files, root=ROOT):
    """Built pages whose Markdown source was renamed or removed."""
    built = [path for folder in COLLECTIONS
             for path in (root / folder / "index.html", *(root / folder).glob("*/index.html"))]
    return [p for p in built if p.is_file() and p.relative_to(root).as_posix() not in files]


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="only report pages that need a rebuild")
    args = parser.parse_args()
    try:
        files = render_all()
    except (ValueError, yaml.YAMLError) as error:
        print(f"Pages were not built: {error}", file=sys.stderr)
        return 1

    changed = [name for name, text in files.items()
               if not (ROOT / name).is_file() or (ROOT / name).read_text(encoding="utf-8") != text]
    stale = stale_pages(files)
    if args.check:
        for name in changed + [p.relative_to(ROOT).as_posix() for p in stale]:
            print(f"Out of date: {name}. Run python3 scripts/build_writings.py", file=sys.stderr)
        return 1 if changed or stale else 0

    for name in changed:
        path = ROOT / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(files[name], encoding="utf-8")
        print(f"Wrote {name}")
    for path in stale:
        path.unlink()
        print(f"Removed {path.relative_to(ROOT)}")
        if path.parent.name not in COLLECTIONS and not any(path.parent.iterdir()):
            path.parent.rmdir()
    if not changed and not stale:
        print("Pages are up to date.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

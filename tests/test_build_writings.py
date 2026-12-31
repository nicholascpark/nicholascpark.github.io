from pathlib import Path
import shutil
import tempfile
import unittest

from scripts.build_writings import ROOT, parse_writing, render_all, stale_pages


def source(title="A title", date="2026-01-02", extra="", body="Some *text*."):
    return f"---\ntitle: {title}\ndate: {date}\n{extra}---\n\n{body}\n"


class BuildWritingsTests(unittest.TestCase):
    def make_site(self, **writings):
        root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, root)
        for name in ("index.html", "site.config.yaml", "site/profile.json", "templates/writing.html.j2"):
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / name, root / name)
        (root / "writings").mkdir()
        for slug, text in writings.items():
            (root / "writings" / f"{slug}.md").write_text(text)
        return root

    def test_no_writings_leaves_only_an_empty_list(self):
        files = render_all(self.make_site())
        self.assertEqual(set(files), {f"{folder}/{page}" for folder in ("writings", "rl-projects")
                                      for page in ("index.json", "index.html")})
        self.assertEqual(files["writings/index.json"], "[]\n")
        self.assertIn("Nothing published yet.", files["writings/index.html"])

    def test_pages_are_listed_newest_first_and_titles_are_escaped(self):
        files = render_all(self.make_site(
            old=source("Old", "2025-01-02"), new=source("Tom & <Jerry>", "2026-01-02")))
        archive = files["writings/index.html"]
        self.assertLess(archive.index("/writings/new/"), archive.index("/writings/old/"))
        page = files["writings/new/index.html"]
        self.assertIn("Tom &amp; &lt;Jerry&gt;</h1>", page)
        self.assertIn("<em>text</em>", page)
        self.assertIn("January 2, 2026", page)

    def test_summary_falls_back_to_the_opening_text(self):
        self.assertEqual(parse_writing("a", source())["summary"], "Some text.")
        described = parse_writing("a", source(extra="description: Mine\n"))
        self.assertEqual(described["summary"], "Mine")

    def test_question_and_thesis_open_the_page_only_when_given(self):
        opening = "question: 'Does \"it\" survive?'\nthesis: It can't.\n"
        files = render_all(self.make_site(plain=source(), full=source(extra=opening)))
        self.assertNotIn('class="opening"', files["writings/plain/index.html"])
        self.assertIn("Does “it” survive?", files["writings/full/index.html"])
        self.assertIn("It can’t.", files["writings/full/index.html"])

    def test_symbols_in_a_title_are_typeset_and_escaped(self):
        page = render_all(self.make_site(a=source('\'"x < 1" - Why\'')))["writings/a/index.html"]
        self.assertIn("“x &lt; 1” – Why</h1>", page)

    def test_projects_have_their_own_pages_link_and_result(self):
        root = self.make_site()
        (root / "rl-projects").mkdir()
        (root / "rl-projects/demo.md").write_text(source(extra="link: https://example.com/x\nresult: It learned.\n"))
        files = render_all(root)
        page = files["rl-projects/demo/index.html"]
        self.assertIn('<a href="/rl-projects/">RL Environments &amp; Projects</a>', page)
        self.assertIn('href="https://example.com/x"', page)
        self.assertIn("It learned.", page)
        self.assertEqual(files["writings/index.json"], "[]\n")

    def test_mistakes_are_rejected(self):
        for slug, text in {
            "Bad Name": source(), "no-front-matter": "Text.", "no-title": source(title=""),
            "bad-date": source(date="January"), "typo": source(extra="descripton: x\n"),
            "empty": source(body=""), "bad-link": source(extra="link: javascript:alert(1)\n"),
        }.items():
            with self.subTest(slug), self.assertRaises(ValueError):
                parse_writing(slug, text)

    def test_page_without_a_source_is_stale(self):
        root = self.make_site(kept=source())
        for slug in ("kept", "gone"):
            (root / "writings" / slug).mkdir()
            (root / "writings" / slug / "index.html").write_text("")
        self.assertEqual(stale_pages(render_all(root), root), [root / "writings/gone/index.html"])


if __name__ == "__main__":
    unittest.main()

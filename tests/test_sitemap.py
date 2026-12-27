"""python3 -m unittest tests/test_sitemap.py"""
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import sitemap  # noqa: E402


def commit(repo, when, **files):
    for name, text in files.items():
        path = repo / name.replace("__", "/").replace("_html", ".html")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    env = {**os.environ, "GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when}
    subprocess.run(["git", "-C", str(repo), "add", "-A"], check=True)
    subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@example.com",
                    "commit", "-qm", "x"], check=True, env=env)


class Sitemap(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name) / "repo"
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True)
        commit(self.repo, "2026-01-02T12:00:00Z", a_html="one", b__index_html="one")
        # 23:30 in New York is the next day in UTC.
        commit(self.repo, "2026-03-04T23:30:00-05:00", a_html="two")

    def test_each_page_gets_the_utc_date_of_its_own_last_commit(self):
        self.assertEqual(sitemap.last_commit_dates(self.repo), {"a.html": "2026-03-05", "b/index.html": "2026-01-02"})

    def test_a_shallow_clone_gives_no_dates_instead_of_wrong_ones(self):
        shallow = self.repo.parent / "shallow"
        subprocess.run(["git", "clone", "-q", "--depth", "1", self.repo.as_uri(), str(shallow)], check=True)
        self.assertIsNone(sitemap.last_commit_dates(shallow))

    def test_a_page_with_no_commit_is_listed_without_a_date(self):
        xml = sitemap.render(["a.html", "new.html"], {"a.html": "2026-03-05"})
        self.assertIn("<url><loc>https://austegard.com/a.html</loc><lastmod>2026-03-05</lastmod></url>", xml)
        self.assertIn("<url><loc>https://austegard.com/new.html</loc></url>", xml)

    def test_the_deploy_fetches_the_history_and_runs_the_script(self):
        deploy = (ROOT / ".github/workflows/deploy.yml").read_text(encoding="utf-8")
        self.assertRegex(deploy, r"uses: actions/checkout@v\d+\n        with:\n(?:          .*\n)*?          fetch-depth: 0\n")
        self.assertTrue(re.search(r"python3 scripts/sitemap\.py /tmp/gh-deploy$", deploy, re.M))


if __name__ == "__main__":
    unittest.main()

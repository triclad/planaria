"""What Planaria relies on in its copy of Launchkit. Offline. Run with the environment pack-launchkit.mjs makes:
.cache/launchkit/env/bin/python -m unittest discover -s vendor/launchkit/tests"""

import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from launchkit import readiness, tf  # noqa: E402
from launchkit.api import ApiError, Identity  # noqa: E402
from launchkit.cli import _approved, main  # noqa: E402
from launchkit.discover import discover  # noqa: E402, F401
from launchkit.spec import Manifest  # noqa: E402

STARTER = """version: 1
product: {name: "Rocket Notes", slug: "rocket-notes"}
surfaces: {web: {}}
google: {create_project: false}
analytics: {events: {note_created: {"on": [web]}}}
"""
LAUNCHED = """version: 1
product: {name: Rocket Notes, slug: rocket-notes, domain: rocket.example}
surfaces: {web: {repo: example/rocket}}
google: {gcp_project: rocket-notes-app, ops_project: rocket-ops}
monetization: {model: none}
ops: {errors: {provider: sentry}, uptime: {provider: sentry}}
"""
CRITERIA = {"accessible", "observable", "maintainable", "upgradable", "monetizable"}


class FakeGitHub:
    def __init__(self):
        run = {"name": "Pages", "app": {"slug": "cloudflare-workers-and-pages"}, "conclusion": "success"}
        repo = "/repos/example/rocket"
        self.routes = {
            repo: {"default_branch": "main"}, f"{repo}/branches/main": {"protected": True, "commit": {"sha": "a" * 40}},
            f"{repo}/actions/runs?branch=main&per_page=20": {"workflow_runs": [
                {"name": "ci", "status": "completed", "conclusion": "success", "head_sha": "a" * 40}]},
            f"{repo}/commits/{'a' * 40}/check-runs?per_page=100": {"check_runs": [run]},
            f"{repo}/commits/{'b' * 40}/check-runs?per_page=100": {"check_runs": [run]},
            f"{repo}/commits?sha=main&per_page=6": [{"sha": "a" * 40}, {"sha": "b" * 40}]}

    def get(self, path):
        if path not in self.routes:
            raise ApiError("GET", path, 404, "Not Found")
        return self.routes[path]


class Trust(unittest.TestCase):
    def test_knows_the_certificate_authorities_on_a_computer_without_the_builders_folders(self):
        with mock.patch.dict(os.environ, SSL_CERT_FILE="/nowhere", SSL_CERT_DIR="/nowhere"):
            self.assertGreater(readiness._trust().cert_store_stats()["x509_ca"], 50)


class Copy(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)

    def manifest(self, text):
        path = self.dir / "launch.yaml"
        path.write_text(text, encoding="utf-8")
        return path

    def launch(self, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            try:
                code = main([str(a) for a in args])
            except SystemExit as e:
                code = e.code
        return code, out.getvalue()

    def test_a_new_product_is_checked_offline(self):
        report = self.dir / "report.json"
        code, _ = self.launch("ready", "-f", self.manifest(STARTER), "--no-cloudflare", "--no-web", "--no-google", "--json", report)
        self.assertEqual(code, 2)
        doc = json.loads(report.read_text(encoding="utf-8"))
        self.assertEqual((doc["kind"], doc["version"], doc["product"], doc["domain"], doc["launched"]),
                         ("launch-readiness", 1, "Rocket Notes", None, False))
        self.assertEqual(set(doc["criteria"]), CRITERIA)

    def test_a_launched_product_is_green_with_reviewed_evidence(self):
        m = Manifest.load(self.manifest(LAUNCHED))
        evidence = readiness.read_evidence_items([
            {"criterion": c, "slot": s, "status": "ok"} for c, s in (
                ("observable", "analytics.tag"), ("observable", "analytics.events"), ("observable", "uptime.monitor"),
                ("maintainable", "alerts.route"))])
        page = '<html><script src="https://js.sentry-cdn.com/x.js"></script></html>'
        r = readiness.run(m.spec(), m.data, gh=FakeGitHub(), days=lambda host: 60, root=self.dir, evidence=evidence,
                          fetch=lambda url: "User-agent: *\nAllow: /" if url.endswith("robots.txt") else page)
        self.assertEqual({c: r.state(c) for c in CRITERIA}, dict.fromkeys(CRITERIA, "green"),
                         [i.line() for i in r.items if i.status != "ok"])

    def test_only_the_commands_planaria_shows_are_there(self):
        for args in (("init",), ("deploy",), ("track",), ("plan", "--only", "cloudflare"), ("apply", "--auto-approve")):
            code, text = self.launch(*args)
            self.assertEqual(code, 2, text)
            self.assertIn("usage: launch", text)

    def test_a_lost_connection_is_not_called_a_refused_sign_in(self):
        from google.auth.exceptions import RefreshError, TransportError
        for error, sentence in ((TransportError("proxy"), "No connection"), (RefreshError("invalid_grant"), "did not accept")):
            with mock.patch("launchkit.cli._context", side_effect=error):
                code, text = self.launch("plan", "-f", self.manifest(LAUNCHED))
            self.assertEqual(code, 1)
            self.assertIn(sentence, text)

    def test_apply_waits_for_a_typed_yes(self):
        stdin, sys.stdin = sys.stdin, io.StringIO("no\n")
        self.addCleanup(setattr, sys, "stdin", stdin)
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertFalse(_approved(type("Args", (), {"auto_approve": False})()))

    def test_terraform_never_writes_into_the_installed_module(self):
        spec = Manifest.load(self.manifest(LAUNCHED)).spec()
        who = Identity(email="owner@example.com", kind="adc", sa_json=None)
        for local in (False, True):
            t = tf.Terraform(spec, who, self.dir / "work", local_state=local)
            self.assertNotEqual(Path(t.module).resolve(), tf.MODULE.resolve())
            self.assertTrue((Path(t.module) / ".terraform.lock.hcl").is_file())
        override = (Path(t.module) / "backend_override.tf").read_text(encoding="utf-8")
        self.assertNotIn("\\", override)
        self.assertIn(os.path.basename("plan-only.tfstate"), override)


if __name__ == "__main__":
    unittest.main()

"""Cross-platform PAL & Harness v2 API deterministic tests."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

RADICE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RADICE))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import agent
import audit
import platform_layer as pal
import tools
import web
from test_deterministici import CFG, ClientFinto, chiama, testo


class TestPlatformLayer(unittest.TestCase):
    def test_detect_platform_returns_valid_adaptive_contract(self):
        info = pal.detect_platform(RADICE)
        self.assertIn(info.os_family, ("macos", "windows", "linux"))
        self.assertIn(info.theme_pack, ("aqua", "fluent", "gtk"))
        self.assertIn(info.button_order, ("primary-right", "primary-left"))
        self.assertIn(info.modifier_key, ("Cmd", "Ctrl"))
        self.assertIn(info.window_controls, ("left", "right"))
        self.assertTrue(Path(info.home_dir).exists())

    def test_validate_workspace_rejects_system_roots_and_accepts_temp(self):
        self.assertFalse(pal.validate_workspace_path("")["ok"])
        self.assertFalse(pal.validate_workspace_path("/")["ok"])
        with tempfile.TemporaryDirectory() as d:
            res = pal.validate_workspace_path(d)
            self.assertTrue(res["ok"])
            self.assertTrue(res["writable"])
            self.assertEqual(res["resolved"], str(Path(d).resolve()))

    def test_telemetry_adapter_cross_platform(self):
        t = pal.collect_system_telemetry()
        self.assertGreaterEqual(t["cpu_count"], 1)
        self.assertIsInstance(t["disks"], list)
        txt = pal.format_telemetry_text(t)
        self.assertIn("OS:", txt)

    def test_pty_session_starts_and_executes_command(self):
        with tempfile.TemporaryDirectory() as d:
            sess = pal.PtySession(Path(d), cols=80, rows=24)
            try:
                self.assertTrue(sess.is_alive())
                sess.resize(100, 30)
                self.assertEqual((sess.cols, sess.rows), (100, 30))
                sess.write("echo HARNESS_PTY_OK\n")
                out = b""
                for _ in range(15):
                    chunk = sess.read_chunk(1024)
                    out += chunk
                    if b"HARNESS_PTY_OK" in out:
                        break
                self.assertIn(b"HARNESS_PTY_OK", out)
            finally:
                sess.close()
                self.assertFalse(sess.is_alive())

    def test_vault_status_and_mocked_storage(self):
        vault = pal.SecretVaultAdapter({"vault": {"backend": "keyring"}})
        st = vault.status()
        self.assertIn("keyring_label", st)
        with mock.patch.object(vault, "set_in_keyring", return_value=True) as m_set:
            ok, _ = vault.set("TEST_KEY", "secret-val", backend="keyring")
            self.assertTrue(ok)
            m_set.assert_called_once_with("TEST_KEY", "secret-val")


class TestHarnessV2API(unittest.TestCase):
    TOKEN = "harness-v2-test-token-1234567890"

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="harness_v2_"))
        self.ws = self.tmp / "ws"
        self.ws.mkdir()
        self.base = self.tmp / "base"
        self.base.mkdir()
        for f in ("pagina.html", "manifest.json", "icona.svg"):
            shutil.copy(RADICE / f, self.base / f)
        (self.base / "config.json").write_text(json.dumps(CFG), encoding="utf-8")

        self._orig = (audit.DATI, audit.FILE, audit.BLOCCO, web.BASE, web.FILE_CHIAVE, web.FILE_REVOCHE)
        audit.DATI = self.tmp / "dati"
        audit.FILE = audit.DATI / "audit.jsonl"
        audit.BLOCCO = audit.DATI / "BLOCCATO"
        web.BASE = self.base
        web.FILE_CHIAVE = audit.DATI / "cookie.key"
        web.FILE_REVOCHE = audit.DATI / "revocate.json"
        web.RUNS.clear()
        web.TENTATIVI.clear()
        web.REVOCATE.clear()

    def tearDown(self):
        audit.DATI, audit.FILE, audit.BLOCCO, web.BASE, web.FILE_CHIAVE, web.FILE_REVOCHE = self._orig
        web.RUNS.clear()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _app(self, copione=(), cfg_extra=None):
        c = json.loads(json.dumps(CFG))
        if cfg_extra:
            c.update(cfg_extra)
        return web.crea_app(c, self.ws, "chiave-finta", ClientFinto(copione), agent.RateLimiter(10000), self.TOKEN)

    def _auth_client(self, app):
        c = app.test_client()
        r = c.post("/login", data={"token": self.TOKEN})
        self.assertEqual(r.status_code, 303)
        return c

    def test_onboarding_endpoints_and_zero_plaintext_secrets_in_config(self):
        app = self._app()
        c = app.test_client()
        # Before onboarding completes on loopback, platform & setup endpoints are reachable
        r = c.get("/api/v2/platform")
        self.assertEqual(r.status_code, 200)
        data = r.get_json()
        self.assertFalse(data["onboarding_completed"])
        self.assertTrue(data["can_setup"])

        # Validate workspace
        self.assertFalse(c.post("/api/v2/setup/validate-workspace", json={"path": "/"}).get_json()["ok"])
        self.assertTrue(c.post("/api/v2/setup/validate-workspace", json={"path": str(self.ws)}).get_json()["ok"])

        # Save onboarding setup with mocked vault so secrets never touch config.json
        with mock.patch.object(pal.SecretVaultAdapter, "set", return_value=(True, "mocked vault")) as m_set:
            res = c.post(
                "/api/v2/setup/save",
                json={
                    "workspace": str(self.ws),
                    "theme": "dark",
                    "os_override": "macos",
                    "language": "en",
                    "license_accepted": True,
                    "complete_onboarding": True,
                    "vault_backend": "keyring",
                    "modo_conferme": "comodo",
                    "verifica_mode": "base",
                    "secrets": {"gemini": "SUPER_SECRET_KEY_VALUE_999"},
                },
            )
            self.assertEqual(res.status_code, 200)
            self.assertTrue(res.get_json()["onboarding_completed"])
            m_set.assert_called()

        # Verify zero secrets were written to config.json
        saved_cfg = (self.base / "config.json").read_text(encoding="utf-8")
        self.assertNotIn("SUPER_SECRET_KEY_VALUE_999", saved_cfg)
        self.assertIn('"onboarding_completed": true', saved_cfg)

        # Verify env check requires auth once onboarding is completed
        self.assertEqual(c.post("/api/v2/setup/verify-env", json={}).status_code, 401)
        ac = self._auth_client(app)
        env = ac.post("/api/v2/setup/verify-env", json={})
        self.assertEqual(env.status_code, 200)
        self.assertGreaterEqual(len(env.get_json()["steps"]), 4)

    def test_workspace_tree_editor_and_protections(self):
        (self.ws / "hello.py").write_text("print('hi')\n", encoding="utf-8")
        (self.ws / ".env").write_text("SECRET=1\n", encoding="utf-8")
        c = self._auth_client(self._app())

        tree = c.get("/api/v2/tree").get_json()["tree"]
        names = {n["name"]: n for n in tree}
        self.assertIn("hello.py", names)
        self.assertFalse(names["hello.py"]["protected"])
        self.assertTrue(names[".env"]["protected"])

        # Read and write allowed workspace file
        f = c.get("/api/v2/file?path=hello.py")
        self.assertEqual(f.status_code, 200)
        self.assertEqual(f.get_json()["content"], "print('hi')\n")

        w = c.post("/api/v2/file", json={"path": "hello.py", "content": "print('updated')\n"})
        self.assertEqual(w.status_code, 200)
        self.assertEqual((self.ws / "hello.py").read_text(encoding="utf-8"), "print('updated')\n")

        # Protected and traversal writes blocked
        self.assertEqual(c.get("/api/v2/file?path=.env").status_code, 404)
        self.assertEqual(c.post("/api/v2/file", json={"path": ".env", "content": "x"}).status_code, 403)
        self.assertEqual(c.post("/api/v2/file", json={"path": "../escape.txt", "content": "x"}).status_code, 403)

    def test_git_integration_snippets_telemetry_and_trace(self):
        subprocess.run(["git", "init"], cwd=str(self.ws), check=True, capture_output=True)
        subprocess.run(["git", "config", "user.email", "test@local"], cwd=str(self.ws), check=True)
        subprocess.run(["git", "config", "user.name", "Test User"], cwd=str(self.ws), check=True)
        (self.ws / "app.py").write_text("x = 1\n", encoding="utf-8")

        c = self._auth_client(self._app([chiama("list_dir"), testo("Fatto")]))

        # Git status, stage, commit
        st = c.get("/api/v2/git/status").get_json()
        self.assertTrue(st["is_repo"])
        self.assertEqual(st["files"][0]["path"], "app.py")
        self.assertTrue(c.post("/api/v2/git/stage", json={"path": "app.py"}).get_json()["ok"])
        self.assertTrue(c.post("/api/v2/git/commit", json={"message": "initial commit"}).get_json()["ok"])
        st2 = c.get("/api/v2/git/status").get_json()
        self.assertEqual(st2["commits"][0]["subject"], "initial commit")

        # Snippets CRUD
        sn = c.post("/api/v2/snippets", json={"title": "Auth helper", "content": "def ok(): pass", "language": "python"}).get_json()["snippet"]
        self.assertEqual(len(c.get("/api/v2/snippets").get_json()["snippets"]), 1)
        self.assertEqual(c.delete(f"/api/v2/snippets/{sn['id']}").status_code, 200)
        self.assertEqual(len(c.get("/api/v2/snippets").get_json()["snippets"]), 0)

        # Telemetry
        tel = c.get("/api/v2/telemetry")
        self.assertEqual(tel.status_code, 200)
        self.assertGreaterEqual(tel.get_json()["cpu_count"], 1)

        # Run trace
        rid = c.post("/api/nuovo", json={"obiettivo": "elenca i file"}).get_json()["id"]
        import time as _t
        for _ in range(50):
            s = c.get("/api/stato").get_json()
            if s["runs"] and not s["runs"][0]["attivo"]:
                break
            _t.sleep(0.1)
        tr = c.get(f"/api/v2/runs/{rid}/trace")
        self.assertEqual(tr.status_code, 200)
        self.assertEqual(tr.get_json()["steps"][0]["tool"], "list_dir")


if __name__ == "__main__":
    unittest.main(verbosity=2)

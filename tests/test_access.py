"""Access control tests. Run: python3 -m unittest discover -s tests"""
import http.client
import importlib.machinery
import importlib.util
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

SCRIPT = str(Path(__file__).resolve().parent.parent / "agy-export")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class AccessTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.home = tempfile.TemporaryDirectory()
        cls.env = dict(os.environ, HOME=cls.home.name, PYTHONDONTWRITEBYTECODE="1")
        cls.port = free_port()
        cls.server = subprocess.Popen([sys.executable, SCRIPT, "serve", "--port", str(cls.port)], env=cls.env,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.config = Path(cls.home.name) / ".config" / "agy-export"
        for _ in range(100):
            try:
                socket.create_connection(("127.0.0.1", cls.port), timeout=0.2).close()
                return
            except OSError:
                time.sleep(0.1)
        raise RuntimeError("server did not start")

    @classmethod
    def tearDownClass(cls):
        cls.server.kill()
        cls.server.wait()
        cls.home.cleanup()

    def req(self, headers=None, method="GET", path="/api/health", host=None, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.putrequest(method, path, skip_host=True)
        conn.putheader("Host", host or f"127.0.0.1:{self.port}")
        for key, value in (headers or {}).items():
            conn.putheader(key, value)
        if body is not None:
            conn.putheader("Content-Length", str(len(body)))
        conn.endheaders(body)
        res = conn.getresponse()
        res.read()
        conn.close()
        return res

    def cli(self, *args):
        return subprocess.run([sys.executable, SCRIPT, "access", *args], env=self.env, capture_output=True, text=True)

    def test_legitimate_callers(self):
        same = {"Sec-Fetch-Site": "same-origin"}
        self.assertEqual(self.req().status, 200)  # command line
        self.assertEqual(self.req(same).status, 200)  # userscript manager, dashboard GET
        self.assertEqual(self.req({"Origin": f"http://127.0.0.1:{self.port}"}).status, 200)  # dashboard POST
        self.assertEqual(self.req({"Origin": "moz-extension://abc"}).status, 200)
        self.assertEqual(self.req(host=f"localhost:{self.port}").status, 200)
        link = {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"}
        self.assertEqual(self.req(link, path="/dashboard").status, 200)

    def test_rejections(self):
        for headers in ({"Origin": "https://evil.example"}, {"Origin": "null"},
                        {"Origin": "http://localhost:9", "Sec-Fetch-Site": "same-site"},
                        {"Sec-Fetch-Site": "cross-site"}, {"Sec-Fetch-Site": "same-site"},
                        {"X-Forwarded-For": "100.64.0.9"}):
            res = self.req(headers)
            self.assertEqual(res.status, 403, headers)
            self.assertIsNone(res.getheader("Access-Control-Allow-Origin"))
        for host in ("evil.example", f"evil.example:{self.port}", "127.0.0.1", "127.0.0.1:1"):
            self.assertEqual(self.req(host=host).status, 403, host)
        link = {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"}
        self.assertEqual(self.req(link, path="/api/orca/export/chat/x?save=1").status, 403)
        self.assertEqual(self.req({"Origin": "https://evil.example"}, method="OPTIONS").status, 403)

    def test_blocked_post_has_no_side_effect(self):
        body = json.dumps({"session_id": "s1", "hook_event_name": "Stop"}).encode()
        res = self.req({"Origin": "https://evil.example"}, "POST", "/api/hooks/claude", body=body)
        self.assertEqual(res.status, 403)
        self.assertFalse((self.config / "claude-hooks.json").exists())

    def test_cors_is_never_wildcard(self):
        self.assertIsNone(self.req().getheader("Access-Control-Allow-Origin"))
        res = self.req({"Origin": "moz-extension://abc"})
        self.assertEqual(res.getheader("Access-Control-Allow-Origin"), "moz-extension://abc")

    def test_log_allow_and_remove_without_restart(self):
        headers = {"Origin": "https://tool.example"}
        self.assertEqual(self.req(headers, path="/api/health?secret=1").status, 403)
        log = (self.config / "blocked.log").read_text(encoding="utf-8")
        self.assertIn("https://tool.example", log)
        self.assertNotIn("secret", log)
        self.assertIn("https://tool.example", self.cli("blocked").stdout)
        self.assertEqual(self.cli("allow", "https://tool.example", "--who", "t", "--why", "t").returncode, 0)
        self.assertEqual(self.req(headers).status, 200)
        self.assertEqual(self.cli("remove", "https://tool.example").returncode, 0)
        self.assertEqual(self.req(headers).status, 403)
        self.assertEqual(self.cli("allow", "null", "--who", "t", "--why", "t").returncode, 1)

    def test_observe_mode_and_broken_file(self):
        headers = {"Origin": "https://observe.example"}
        self.cli("mode", "observe")
        try:
            self.assertEqual(self.req(headers).status, 200)
        finally:
            self.cli("mode", "enforce")
        self.assertEqual(self.req(headers).status, 403)
        path = self.config / "allowlist.json"
        good = path.read_text(encoding="utf-8")
        path.write_text("{broken", encoding="utf-8")
        try:
            self.assertEqual(self.req().status, 200)
            self.assertEqual(self.req(headers).status, 403)
        finally:
            path.write_text(good, encoding="utf-8")

    def test_log_is_bounded(self):
        loader = importlib.machinery.SourceFileLoader("agyx", SCRIPT)
        module = importlib.util.module_from_spec(importlib.util.spec_from_loader("agyx", loader))
        sys.modules["agyx"] = module
        sys.dont_write_bytecode = True
        loader.exec_module(module)
        with tempfile.TemporaryDirectory() as tmp:
            module.ACCESS_BLOCKED_PATH = Path(tmp) / "blocked.log"
            module.ACCESS_BLOCKED_MAX_BYTES = 2000
            for _ in range(200):
                module.record_blocked({"Origin": "x" * 1000}, "GET", "/p", "origin", True)
            self.assertLess(sum(f.stat().st_size for f in Path(tmp).iterdir()), 6000)


if __name__ == "__main__":
    unittest.main()

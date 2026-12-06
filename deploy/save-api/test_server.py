import http.client
import itertools
import json
import os
import tempfile
import threading
import unittest

import server

_ips = itertools.count(1)


class ApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.srv = server.make_server(os.path.join(cls.tmp.name, "t.db"), "127.0.0.1", 0)
        cls.port = cls.srv.server_address[1]
        cls.thread = threading.Thread(target=cls.srv.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        cls.thread.join(5)
        cls.tmp.cleanup()

    def setUp(self):
        # unique client IP per test so rate limits never leak between tests
        self.ip = "10.1.%d.%d" % divmod(next(_ips), 250)

    def call(self, method, path, body=None, token=None, raw=None, ctype="application/json"):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {"X-Real-IP": self.ip}
        data = None
        if raw is not None:
            data = raw
        elif body is not None:
            data = json.dumps(body).encode()
        if data is not None:
            headers["Content-Type"] = ctype
        if token:
            headers["Authorization"] = "Bearer " + token
        conn.request(method, path, body=data, headers=headers)
        resp = conn.getresponse()
        text = resp.read()
        out = json.loads(text) if text else None
        hdrs = {k.lower(): v for k, v in resp.getheaders()}
        conn.close()
        return resp.status, out, hdrs

    def reg(self, name, pin="1234"):
        return self.call("POST", "/api/register", {"username": name, "pin": pin})

    def test_health(self):
        st, out, h = self.call("GET", "/api/health")
        self.assertEqual((st, out), (200, {"ok": True}))
        self.assertEqual(h["cache-control"], "no-store")
        self.assertEqual(h["content-type"], "application/json")
        self.assertNotIn("access-control-allow-origin", h)

    def test_register_and_duplicate(self):
        st, out, _ = self.reg("Alice B")
        self.assertEqual(st, 201)
        self.assertEqual(out["username"], "Alice B")
        self.assertTrue(len(out["token"]) >= 40)
        st, out, _ = self.reg("alice b")
        self.assertEqual((st, out), (409, {"error": "taken"}))

    def test_bad_username_and_pin(self):
        for name in ["ab", "x" * 21, "bad<name>", "emoji☃x", "", None, 5]:
            st, out, _ = self.call("POST", "/api/register", {"username": name, "pin": "1234"})
            self.assertEqual(st, 400, name)
            self.assertIn("error", out)
        self.ip = "10.9.9.9"  # fresh IP: register attempts are rate limited
        for pin in ["123", "1234567", "12a4", "", 1234, None, "١٢٣٤"]:
            st, out, _ = self.call("POST", "/api/register", {"username": "goodname", "pin": pin})
            self.assertEqual(st, 400, pin)

    def test_username_trimmed(self):
        st, out, _ = self.reg("  Trim Me  ")
        self.assertEqual((st, out["username"]), (201, "Trim Me"))

    def test_login_ok_and_wrong(self):
        self.reg("Loginer", "4321")
        st, out, _ = self.call("POST", "/api/login", {"username": "LOGINER", "pin": "4321"})
        self.assertEqual(st, 200)
        self.assertEqual(out["username"], "Loginer")
        self.assertTrue(out["token"])
        st, out, _ = self.call("POST", "/api/login", {"username": "Loginer", "pin": "0000"})
        self.assertEqual((st, out), (401, {"error": "wrong"}))
        st, out, _ = self.call("POST", "/api/login", {"username": "nobody", "pin": "0000"})
        self.assertEqual(st, 401)

    def test_lockout_after_five_wrong(self):
        self.reg("Locky", "1111")
        for _ in range(5):
            st, _, _ = self.call("POST", "/api/login", {"username": "Locky", "pin": "9999"})
            self.assertEqual(st, 401)
        st, out, _ = self.call("POST", "/api/login", {"username": "Locky", "pin": "1111"})
        self.assertEqual(st, 429)
        self.assertEqual(out["error"], "locked")
        self.assertGreater(out["retryAfter"], 0)
        # A lockout is per visitor: the owner on another network can still sign in.
        self.ip = "10.200.0.1"
        st, _, _ = self.call("POST", "/api/login", {"username": "Locky", "pin": "1111"})
        self.assertEqual(st, 200)

    def test_parallel_guesses_respect_lockout(self):
        self.reg("Racer", "2222")
        results = []

        def guess():
            st, _, _ = self.call("POST", "/api/login", {"username": "Racer", "pin": "9999"})
            results.append(st)

        threads = [threading.Thread(target=guess) for _ in range(12)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(30)
        # Only 5 guesses may reach the PIN check; the rest are refused (429) or told to retry (503).
        self.assertEqual(results.count(401), 5)
        self.assertEqual(len(results), 12)

    def test_ipv6_same_network_shares_limits(self):
        self.reg("Sixer", "3333")
        for i in range(5):
            self.ip = "2001:db8:1:2::%x" % (i + 1)
            st, _, _ = self.call("POST", "/api/login", {"username": "Sixer", "pin": "9999"})
            self.assertEqual(st, 401)
        self.ip = "2001:db8:1:2::ff"
        st, _, _ = self.call("POST", "/api/login", {"username": "Sixer", "pin": "3333"})
        self.assertEqual(st, 429)

    def test_register_ip_limit(self):
        for i in range(10):
            st, _, _ = self.reg("ratelim%d" % i)
            self.assertEqual(st, 201)
        st, out, _ = self.reg("ratelim99")
        self.assertEqual(st, 429)
        self.assertIn("retryAfter", out)

    def test_progress_round_trip(self):
        tok = self.reg("Roundtrip")[1]["token"]
        st, out, _ = self.call("GET", "/api/progress", token=tok)
        self.assertEqual((st, out), (200, {"completed": [], "dogName": "", "lastLevel": None}))
        st, out, _ = self.call(
            "PUT", "/api/progress", {"completed": [3, 1], "dogName": "Rex", "lastLevel": 4}, token=tok
        )
        self.assertEqual((st, out), (200, {"completed": [1, 3], "dogName": "Rex", "lastLevel": 4}))
        st, out, _ = self.call("GET", "/api/progress", token=tok)
        self.assertEqual(out, {"completed": [1, 3], "dogName": "Rex", "lastLevel": 4})

    def test_union_merge(self):
        tok = self.reg("Merger")[1]["token"]
        self.call("PUT", "/api/progress", {"completed": [1, 2]}, token=tok)
        st, out, _ = self.call("PUT", "/api/progress", {"completed": [3]}, token=tok)
        self.assertEqual(out["completed"], [1, 2, 3])
        # bad entries ignored, dogName kept when empty, lastLevel last write wins
        st, out, _ = self.call(
            "PUT",
            "/api/progress",
            {"completed": [0, 1000, -1, "5", 2.5, True, None, 7], "dogName": "Rex", "lastLevel": 9},
            token=tok,
        )
        self.assertEqual(out["completed"], [1, 2, 3, 7])
        st, out, _ = self.call("PUT", "/api/progress", {"completed": [], "dogName": "", "lastLevel": None}, token=tok)
        self.assertEqual(out["dogName"], "Rex")
        self.assertIsNone(out["lastLevel"])

    def test_completed_cap(self):
        tok = self.reg("Capper")[1]["token"]
        st, out, _ = self.call("PUT", "/api/progress", {"completed": list(range(1, 900))}, token=tok)
        self.assertEqual(st, 413)  # over 4 KB
        st, out, _ = self.call("PUT", "/api/progress", {"completed": list(range(1, 700))}, token=tok)
        self.assertLessEqual(len(out["completed"]), 200)

    def test_dog_name_sanitizing(self):
        tok = self.reg("Doggy")[1]["token"]
        evil = "<b>Re‮x\x00\x07‏</b>⁦" + "x" * 40
        st, out, _ = self.call("PUT", "/api/progress", {"dogName": evil}, token=tok)
        self.assertEqual(st, 200)
        name = out["dogName"]
        self.assertLessEqual(len(name), 20)
        for bad in "<>\x00\x07‮‏⁦":
            self.assertNotIn(bad, name)
        self.assertTrue(name.startswith("bRex/bxxx"))

    def test_oversized_body(self):
        big = json.dumps({"username": "bigguy", "pin": "1234", "pad": "x" * 5000}).encode()
        st, out, _ = self.call("POST", "/api/register", raw=big)
        self.assertEqual(st, 413)

    def test_content_type_and_bad_json(self):
        st, _, _ = self.call("POST", "/api/login", raw=b"{}", ctype="text/plain")
        self.assertEqual(st, 415)
        st, _, _ = self.call("POST", "/api/login", raw=b"{not json")
        self.assertEqual(st, 400)

    def test_bad_token(self):
        for tok in [None, "nope"]:
            self.assertEqual(self.call("GET", "/api/progress", token=tok)[:2], (401, {"error": "auth"}))
        self.assertEqual(self.call("PUT", "/api/progress", {"completed": [1]}, token="nope")[0], 401)
        self.assertEqual(self.call("DELETE", "/api/account", token="nope")[0], 401)

    def test_logout_revokes(self):
        tok = self.reg("Leaver")[1]["token"]
        st, out, _ = self.call("POST", "/api/logout", token=tok)
        self.assertEqual((st, out), (204, None))
        self.assertEqual(self.call("GET", "/api/progress", token=tok)[0], 401)

    def test_delete_account(self):
        tok = self.reg("Goner", "5555")[1]["token"]
        self.call("PUT", "/api/progress", {"completed": [1]}, token=tok)
        st, out, _ = self.call("DELETE", "/api/account", token=tok)
        self.assertEqual((st, out), (204, None))
        self.assertEqual(self.call("GET", "/api/progress", token=tok)[0], 401)
        self.assertEqual(self.call("POST", "/api/login", {"username": "Goner", "pin": "5555"})[0], 401)
        self.assertEqual(self.reg("Goner")[0], 201)  # name is free again

    def test_expired_token(self):
        import sqlite3

        tok = self.reg("Expirer")[1]["token"]
        conn = sqlite3.connect(self.srv.db_path)
        conn.execute("UPDATE tokens SET expires = 1")
        conn.commit()
        conn.close()
        self.assertEqual(self.call("GET", "/api/progress", token=tok)[0], 401)

    def test_404_and_405(self):
        st, out, _ = self.call("GET", "/api/nothing")
        self.assertEqual((st, out), (404, {"error": "not found"}))
        self.assertEqual(self.call("GET", "/")[0], 404)
        self.assertEqual(self.call("GET", "/api/login")[0], 405)
        self.assertEqual(self.call("POST", "/api/health", {})[0], 405)

    def test_pin_not_stored_plain(self):
        import sqlite3

        self.reg("Hashy", "246810")
        conn = sqlite3.connect(self.srv.db_path)
        row = conn.execute("SELECT salt, pin_hash FROM users WHERE ukey = 'hashy'").fetchone()
        conn.close()
        self.assertEqual(len(row[0]), 16)
        self.assertNotIn(b"246810", bytes(row[1]))


if __name__ == "__main__":
    unittest.main()

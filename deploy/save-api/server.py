"""Clovercroft save-game API. Python standard library only."""

import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
import unicodedata
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

MAX_BODY = 4096
DRAIN_LIMIT = 65536
TOKEN_LIFETIME = 180 * 24 * 3600
LOGIN_WINDOW = 15 * 60
USER_FAIL_LIMIT = 5
IP_FAIL_LIMIT = 20
USER_GLOBAL_LIMIT = 30
USER_GLOBAL_WINDOW = 3600
MAX_LIMITER_KEYS = 50000
HASH_SLOTS = 2
HASH_WAIT = 3.0
REGISTER_WINDOW = 3600
REGISTER_LIMIT = 10
MAX_COMPLETED = 200
MAX_LEVEL = 999
DOG_MAX = 20

USERNAME_RE = re.compile(r"[A-Za-z0-9 _-]{3,20}")
PIN_RE = re.compile(r"[0-9]{4,6}")
BIDI = {0x200E, 0x200F} | set(range(0x202A, 0x202F)) | set(range(0x2066, 0x206A))

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    ukey TEXT NOT NULL UNIQUE,
    salt BLOB NOT NULL,
    pin_hash BLOB NOT NULL,
    created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
    hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created REAL NOT NULL,
    last_seen REAL NOT NULL,
    expires REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS tokens_user ON tokens(user_id);
CREATE TABLE IF NOT EXISTS progress (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    completed TEXT NOT NULL DEFAULT '[]',
    dog_name TEXT NOT NULL DEFAULT '',
    last_level INTEGER
);
"""


# scrypt uses about 16 MiB per call and releases the GIL, so cap how many run at once
# (a burst of logins must not exhaust the container memory).
_hash_slots = threading.BoundedSemaphore(HASH_SLOTS)


class Busy(Exception):
    """Raised when no hashing slot frees up in time; the handler answers 503."""


def hash_pin(pin, salt):
    if not _hash_slots.acquire(timeout=HASH_WAIT):
        raise Busy()
    try:
        return hashlib.scrypt(pin.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    finally:
        _hash_slots.release()


DUMMY_SALT = b"\x00" * 16


class Limiter:
    """In-memory sliding-window event counters. Each key remembers its own window."""

    def __init__(self):
        self.lock = threading.Lock()
        self.events = {}  # key -> (window, [timestamps])

    def _live(self, key, window, now):
        _, old = self.events.get(key, (window, ()))
        lst = [t for t in old if now - t < window]
        if lst:
            self.events[key] = (window, lst)
        else:
            self.events.pop(key, None)
        return lst

    def _prune(self, now):
        for k, (w, _) in list(self.events.items()):
            self._live(k, w, now)
        # Still too many live keys: drop the oldest so memory stays bounded.
        if len(self.events) > MAX_LIMITER_KEYS:
            oldest = sorted(self.events.items(), key=lambda kv: kv[1][1][-1])
            for k, _ in oldest[: len(self.events) - MAX_LIMITER_KEYS]:
                self.events.pop(k, None)

    def retry_after(self, key, limit, window):
        """Seconds until allowed again, or 0 when under the limit."""
        now = time.time()
        with self.lock:
            lst = self._live(key, window, now)
            if len(lst) >= limit:
                return max(1, int(lst[0] + window - now) + 1)
        return 0

    def reserve(self, checks):
        """Atomically check every (key, limit, window) and, when all are under their limit,
        record one event on each. Returns 0 on success, else seconds to wait."""
        now = time.time()
        with self.lock:
            wait = 0
            for key, limit, window in checks:
                lst = self._live(key, window, now)
                if len(lst) >= limit:
                    wait = max(wait, max(1, int(lst[0] + window - now) + 1))
            if wait:
                return wait
            if len(self.events) > MAX_LIMITER_KEYS:
                self._prune(now)
            for key, _, window in checks:
                self.events.setdefault(key, (window, []))[1].append(now)
            return 0

    def add(self, key, window):
        self.reserve([(key, float("inf"), window)])

    def forget_one(self, key):
        """Remove the newest event on a key (a reserved attempt that turned out fine)."""
        with self.lock:
            entry = self.events.get(key)
            if entry and entry[1]:
                entry[1].pop()
                if not entry[1]:
                    self.events.pop(key, None)

    def clear(self, key):
        with self.lock:
            self.events.pop(key, None)


def open_db(path):
    conn = sqlite3.connect(path, timeout=10, isolation_level=None)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.row_factory = sqlite3.Row
    return conn


def init_db(path):
    d = os.path.dirname(os.path.abspath(path))
    os.makedirs(d, exist_ok=True)
    with closing(open_db(path)) as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(SCHEMA)


def clean_dog(value):
    if not isinstance(value, str):
        return ""
    out = []
    for ch in value:
        cp = ord(ch)
        if cp in BIDI or ch in "<>":
            continue
        if unicodedata.category(ch) in ("Cc", "Cs"):
            continue
        out.append(ch)
    return "".join(out)[:DOG_MAX].strip()


def clean_level(value):
    if isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= MAX_LEVEL:
        return value
    return None


def clean_completed(value):
    if not isinstance(value, list):
        return set()
    return {v for v in value if clean_level(v) is not None}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "clovercroft-save"
    sys_version = ""
    timeout = 15

    # ---- logging: method, path, status only ----
    def log_request(self, code="-", size="-"):
        path = urlsplit(self.path).path[:200]
        sys.stderr.write("%s %s %s\n" % (self.command, path, code))

    def log_error(self, format, *args):
        sys.stderr.write("error: " + (format % args)[:200] + "\n")

    def log_message(self, format, *args):
        pass

    # ---- plumbing ----
    def client_ip(self):
        """Visitor IP from nginx. IPv6 is reduced to its /64 so one network counts as one visitor."""
        ip = (self.headers.get("X-Real-IP") or "").strip()[:64] or self.client_address[0]
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            return ip
        if addr.version == 6:
            if addr.ipv4_mapped:
                return str(addr.ipv4_mapped)
            return str(ipaddress.ip_network(ip + "/64", strict=False))
        return str(addr)

    def send_json(self, status, obj=None):
        body = b"" if obj is None else json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        if status != 204:
            self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        if body and self.command != "HEAD":
            self.wfile.write(body)

    def read_body(self):
        """Return bytes, or None after sending 413/400."""
        raw = self.headers.get("Content-Length")
        if raw is None:
            return b""
        try:
            length = int(raw)
            if length < 0:
                raise ValueError
        except ValueError:
            self.close_connection = True
            self.send_json(400, {"error": "bad length"})
            return None
        if length > MAX_BODY:
            self.close_connection = True
            remaining = min(length, DRAIN_LIMIT)
            try:
                while remaining > 0:
                    chunk = self.rfile.read(min(remaining, 4096))
                    if not chunk:
                        break
                    remaining -= len(chunk)
            except OSError:
                pass
            self.send_json(413, {"error": "too large"})
            return None
        return self.rfile.read(length) if length else b""

    def parse_json(self, body):
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if ctype != "application/json":
            self.send_json(415, {"error": "json required"})
            return None
        try:
            data = json.loads(body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            self.send_json(400, {"error": "bad json"})
            return None
        if not isinstance(data, dict):
            self.send_json(400, {"error": "bad json"})
            return None
        return data

    def auth(self, conn):
        """Return user row or None. Refreshes last_seen."""
        header = self.headers.get("Authorization") or ""
        if not header.startswith("Bearer "):
            return None
        token = header[7:].strip()
        if not token or len(token) > 200:
            return None
        h = hashlib.sha256(token.encode("utf-8")).hexdigest()
        now = time.time()
        row = conn.execute(
            "SELECT u.id, u.username, t.expires FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.hash = ?",
            (h,),
        ).fetchone()
        if row is None:
            return None
        if row["expires"] <= now:
            conn.execute("DELETE FROM tokens WHERE hash = ?", (h,))
            return None
        conn.execute("UPDATE tokens SET last_seen = ? WHERE hash = ?", (now, h))
        return {"id": row["id"], "username": row["username"], "hash": h}

    def new_token(self, conn, user_id):
        token = secrets.token_urlsafe(32)
        now = time.time()
        conn.execute(
            "INSERT INTO tokens (hash, user_id, created, last_seen, expires) VALUES (?, ?, ?, ?, ?)",
            (hashlib.sha256(token.encode("utf-8")).hexdigest(), user_id, now, now, now + TOKEN_LIFETIME),
        )
        return token

    # ---- dispatch ----
    ROUTES = {
        "/api/health": {"GET": "h_health"},
        "/api/register": {"POST": "h_register"},
        "/api/login": {"POST": "h_login"},
        "/api/progress": {"GET": "h_progress_get", "PUT": "h_progress_put"},
        "/api/account": {"DELETE": "h_account_delete"},
        "/api/logout": {"POST": "h_logout"},
    }
    NEEDS_JSON = {"h_register", "h_login", "h_progress_put"}

    def dispatch(self):
        try:
            body = self.read_body()
            if body is None:
                return
            path = urlsplit(self.path).path
            methods = self.ROUTES.get(path)
            if methods is None:
                return self.send_json(404, {"error": "not found"})
            name = methods.get(self.command)
            if name is None:
                return self.send_json(405, {"error": "method not allowed"})
            data = None
            if name in self.NEEDS_JSON:
                # auth failures should win over body errors for PUT
                if name == "h_progress_put":
                    with closing(open_db(self.server.db_path)) as conn:
                        if self.auth(conn) is None:
                            return self.send_json(401, {"error": "auth"})
                data = self.parse_json(body)
                if data is None:
                    return
            getattr(self, name)(data)
        except Busy:
            self.send_json(503, {"error": "busy"})
        except sqlite3.Error as e:
            sys.stderr.write("db error: %s\n" % type(e).__name__)
            self.send_json(500, {"error": "server"})
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True

    do_GET = do_POST = do_PUT = do_DELETE = do_PATCH = do_OPTIONS = dispatch

    def do_HEAD(self):
        self.send_json(405, {"error": "method not allowed"})

    # ---- handlers ----
    def h_health(self, data):
        self.send_json(200, {"ok": True})

    def h_register(self, data):
        lim = self.server.limiter
        ip = self.client_ip()
        ra = lim.reserve([("rg:" + ip, REGISTER_LIMIT, REGISTER_WINDOW)])
        if ra:
            return self.send_json(429, {"error": "locked", "retryAfter": ra})
        username = data.get("username")
        pin = data.get("pin")
        if not isinstance(username, str):
            return self.send_json(400, {"error": "username required"})
        username = username.strip()
        if not USERNAME_RE.fullmatch(username):
            return self.send_json(400, {"error": "username must be 3 to 20 letters, digits, spaces, _ or -"})
        if not isinstance(pin, str) or not PIN_RE.fullmatch(pin):
            return self.send_json(400, {"error": "pin must be 4 to 6 digits"})
        salt = secrets.token_bytes(16)
        pin_hash = hash_pin(pin, salt)
        with closing(open_db(self.server.db_path)) as conn:
            try:
                conn.execute("BEGIN IMMEDIATE")
                cur = conn.execute(
                    "INSERT INTO users (username, ukey, salt, pin_hash, created) VALUES (?, ?, ?, ?, ?)",
                    (username, username.lower(), salt, pin_hash, time.time()),
                )
                uid = cur.lastrowid
                conn.execute("INSERT INTO progress (user_id) VALUES (?)", (uid,))
                token = self.new_token(conn, uid)
                conn.execute("COMMIT")
            except sqlite3.IntegrityError:
                conn.execute("ROLLBACK")
                return self.send_json(409, {"error": "taken"})
            except sqlite3.Error:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise
        self.send_json(201, {"token": token, "username": username})

    def h_login(self, data):
        lim = self.server.limiter
        ip = self.client_ip()
        username = data.get("username")
        pin = data.get("pin")
        if not isinstance(username, str) or not isinstance(pin, str):
            return self.send_json(401, {"error": "wrong"})
        ukey = username.strip().lower()[:64]
        # Reserve the attempt before the slow hash, so parallel guesses cannot all slip past the
        # check. The per-name limit is per visitor (a stranger cannot lock a coworker out from
        # elsewhere); the softer global per-name limit caps guessing spread over many IPs.
        user_key = "lu:" + ukey + "|" + ip
        global_key = "lg:" + ukey
        ip_key = "li:" + ip
        ra = lim.reserve([
            (user_key, USER_FAIL_LIMIT, LOGIN_WINDOW),
            (global_key, USER_GLOBAL_LIMIT, USER_GLOBAL_WINDOW),
            (ip_key, IP_FAIL_LIMIT, LOGIN_WINDOW),
        ])
        if ra:
            return self.send_json(429, {"error": "locked", "retryAfter": ra})
        with closing(open_db(self.server.db_path)) as conn:
            row = conn.execute(
                "SELECT id, username, salt, pin_hash FROM users WHERE ukey = ?", (ukey,)
            ).fetchone()
            if row is None:
                hash_pin(pin[:64], DUMMY_SALT)  # equalize timing
                ok = False
            else:
                ok = hmac.compare_digest(hash_pin(pin[:64], bytes(row["salt"])), bytes(row["pin_hash"]))
            if not ok:
                return self.send_json(401, {"error": "wrong"})
            lim.clear(user_key)
            lim.forget_one(global_key)
            lim.forget_one(ip_key)
            conn.execute("DELETE FROM tokens WHERE expires < ?", (time.time(),))
            token = self.new_token(conn, row["id"])
            name = row["username"]
        self.send_json(200, {"token": token, "username": name})

    @staticmethod
    def load_progress(conn, uid):
        row = conn.execute(
            "SELECT completed, dog_name, last_level FROM progress WHERE user_id = ?", (uid,)
        ).fetchone()
        if row is None:
            return {"completed": [], "dogName": "", "lastLevel": None}
        return {
            "completed": json.loads(row["completed"]),
            "dogName": row["dog_name"],
            "lastLevel": row["last_level"],
        }

    def h_progress_get(self, data):
        with closing(open_db(self.server.db_path)) as conn:
            user = self.auth(conn)
            if user is None:
                return self.send_json(401, {"error": "auth"})
            out = self.load_progress(conn, user["id"])
        self.send_json(200, out)

    def h_progress_put(self, data):
        with closing(open_db(self.server.db_path)) as conn:
            user = self.auth(conn)
            if user is None:
                return self.send_json(401, {"error": "auth"})
            conn.execute("BEGIN IMMEDIATE")
            try:
                cur = self.load_progress(conn, user["id"])
                merged = sorted(set(cur["completed"]) | clean_completed(data.get("completed")))
                merged = merged[:MAX_COMPLETED]
                dog = clean_dog(data.get("dogName")) or cur["dogName"]
                level = cur["lastLevel"]
                if "lastLevel" in data:
                    if data["lastLevel"] is None:
                        level = None
                    elif clean_level(data["lastLevel"]) is not None:
                        level = data["lastLevel"]
                conn.execute(
                    "INSERT INTO progress (user_id, completed, dog_name, last_level) VALUES (?, ?, ?, ?) "
                    "ON CONFLICT(user_id) DO UPDATE SET completed = excluded.completed, "
                    "dog_name = excluded.dog_name, last_level = excluded.last_level",
                    (user["id"], json.dumps(merged), dog, level),
                )
                conn.execute("COMMIT")
            except BaseException:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise
        self.send_json(200, {"completed": merged, "dogName": dog, "lastLevel": level})

    def h_account_delete(self, data):
        with closing(open_db(self.server.db_path)) as conn:
            user = self.auth(conn)
            if user is None:
                return self.send_json(401, {"error": "auth"})
            conn.execute("DELETE FROM users WHERE id = ?", (user["id"],))
        self.send_json(204)

    def h_logout(self, data):
        with closing(open_db(self.server.db_path)) as conn:
            user = self.auth(conn)
            if user is None:
                return self.send_json(401, {"error": "auth"})
            conn.execute("DELETE FROM tokens WHERE hash = ?", (user["hash"],))
        self.send_json(204)


class SaveServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def make_server(db_path, host="127.0.0.1", port=0):
    init_db(db_path)
    srv = SaveServer((host, port), Handler)
    srv.db_path = db_path
    srv.limiter = Limiter()
    return srv


def main():
    db = os.environ.get("SAVE_DB", "/data/saves.db")
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8081"))
    srv = make_server(db, host, port)
    sys.stderr.write("save api listening on %s:%d\n" % (host, port))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()

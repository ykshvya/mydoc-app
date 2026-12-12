"""Хранилище шлюза (SQLite) — только то, чего нет в API МИС."""
from __future__ import annotations
import hashlib
import hmac
import json
import secrets
import sqlite3
import threading
import time

SCHEMA = """
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY, phone TEXT UNIQUE NOT NULL, password_hash TEXT,
  created REAL NOT NULL, disabled INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS links (
  account_id INTEGER NOT NULL, clinic_id TEXT NOT NULL, role TEXT NOT NULL, mis_id INTEGER NOT NULL,
  PRIMARY KEY (account_id, clinic_id, role));
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL, kind TEXT NOT NULL, family TEXT NOT NULL,
  expires REAL NOT NULL, created REAL NOT NULL, revoked INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS otps (
  phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires REAL NOT NULL, attempts INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS attempts (key TEXT NOT NULL, ts REAL NOT NULL);
CREATE TABLE IF NOT EXISTS protocols (
  id INTEGER PRIMARY KEY, clinic_id TEXT NOT NULL, journal_id INTEGER NOT NULL, patient_id INTEGER NOT NULL,
  doctor_mis_id INTEGER NOT NULL, doctor_name TEXT, template_id TEXT NOT NULL, values_json TEXT NOT NULL,
  status TEXT NOT NULL, version INTEGER NOT NULL, created REAL NOT NULL, updated REAL NOT NULL,
  signed_at REAL, mis_sync TEXT DEFAULT 'gateway', UNIQUE (clinic_id, journal_id));
CREATE TABLE IF NOT EXISTS questionnaires (
  clinic_id TEXT NOT NULL, journal_id INTEGER NOT NULL, patient_id INTEGER NOT NULL, values_json TEXT NOT NULL,
  updated REAL NOT NULL, PRIMARY KEY (clinic_id, journal_id));
CREATE TABLE IF NOT EXISTS visit_state (
  clinic_id TEXT NOT NULL, journal_id INTEGER NOT NULL, state TEXT NOT NULL, updated REAL NOT NULL,
  PRIMARY KEY (clinic_id, journal_id));
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, clinic_id TEXT NOT NULL, patient_id INTEGER NOT NULL, journal_id INTEGER,
  kind TEXT NOT NULL, title TEXT NOT NULL, mime TEXT NOT NULL, blob BLOB, content TEXT, source TEXT,
  published INTEGER DEFAULT 1, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS doctor_assets (
  clinic_id TEXT NOT NULL, doctor_mis_id INTEGER NOT NULL, kind TEXT NOT NULL, png BLOB NOT NULL,
  PRIMARY KEY (clinic_id, doctor_mis_id, kind));
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, role TEXT NOT NULL, clinic_id TEXT, title TEXT NOT NULL,
  body TEXT NOT NULL, ref TEXT, created REAL NOT NULL, read INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS push_tokens (
  account_id INTEGER NOT NULL, token TEXT NOT NULL, platform TEXT, PRIMARY KEY (account_id, token));
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY, channel TEXT NOT NULL, phone TEXT NOT NULL, text TEXT NOT NULL, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, ts REAL NOT NULL, account_id INTEGER, role TEXT, clinic_id TEXT, action TEXT NOT NULL,
  object TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS idempotency (
  key TEXT NOT NULL, account_id INTEGER NOT NULL, response TEXT NOT NULL, created REAL NOT NULL,
  PRIMARY KEY (key, account_id));
CREATE TABLE IF NOT EXISTS pay_sessions (
  token TEXT PRIMARY KEY, clinic_id TEXT NOT NULL, journal_id INTEGER NOT NULL, patient_id INTEGER NOT NULL,
  branch_id INTEGER NOT NULL, master_id INTEGER NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL,
  created REAL NOT NULL);
"""


# ---------- пароли и токены ----------

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000)
    return f"pbkdf2_sha256$200000${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        # одинаковое время ответа, даже если учётки нет
        hashlib.pbkdf2_hmac("sha256", password.encode(), b"0" * 16, 200_000)
        return False
    _, iters, salt, dk = stored.split("$")
    test = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iters))
    return hmac.compare_digest(test.hex(), dk)


def sha(v: str) -> str:
    return hashlib.sha256(v.encode()).hexdigest()


def gen_password(n: int = 10) -> str:
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(n))


class Store:
    def __init__(self, path: str):
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        with self.lock:
            self.db.executescript(SCHEMA)
            self.db.execute("PRAGMA journal_mode=WAL")
            cols = {r[1] for r in self.db.execute("PRAGMA table_info(accounts)")}
            if "pending_hash" not in cols:  # миграция старой базы
                self.db.execute("ALTER TABLE accounts ADD COLUMN pending_hash TEXT")
                self.db.execute("ALTER TABLE accounts ADD COLUMN pending_expires REAL")

    def q(self, sql, args=()):
        with self.lock:
            return [dict(r) for r in self.db.execute(sql, args).fetchall()]

    def one(self, sql, args=()):
        rows = self.q(sql, args)
        return rows[0] if rows else None

    def x(self, sql, args=()):
        with self.lock:
            cur = self.db.execute(sql, args)
            return cur.lastrowid

    # ---------- учётные записи ----------
    def account_by_phone(self, phone):
        return self.one("SELECT * FROM accounts WHERE phone=?", (phone,))

    def ensure_account(self, phone):
        acc = self.account_by_phone(phone)
        if acc:
            return acc
        self.x("INSERT INTO accounts(phone, created) VALUES(?,?)", (phone, time.time()))
        return self.account_by_phone(phone)

    def set_password(self, account_id, password):
        self.x("UPDATE accounts SET password_hash=?, pending_hash=NULL, pending_expires=NULL WHERE id=?",
               (hash_password(password), account_id))

    def issue_password(self, account_id, password, ttl=1800):
        """Новый пароль по запросу «забыл пароль».

        Старый пароль продолжает работать, пока новым не войдут: иначе любой, кто знает
        номер пациента, мог бы выбивать его из приложения бесконечными запросами пароля.
        """
        acc = self.one("SELECT password_hash FROM accounts WHERE id=?", (account_id,))
        if not acc or not acc["password_hash"]:
            return self.set_password(account_id, password)
        self.x("UPDATE accounts SET pending_hash=?, pending_expires=? WHERE id=?",
               (hash_password(password), time.time() + ttl, account_id))

    def check_password(self, acc, password):
        """True, если подошёл текущий пароль или недавно выданный (тогда он становится текущим)."""
        if verify_password(password, acc["password_hash"] if acc else None):
            return True
        if acc and acc.get("pending_hash") and (acc.get("pending_expires") or 0) > time.time() \
                and verify_password(password, acc["pending_hash"]):
            self.x("UPDATE accounts SET password_hash=pending_hash, pending_hash=NULL, pending_expires=NULL WHERE id=?",
                   (acc["id"],))
            return True
        return False

    def link(self, account_id, clinic_id, role, mis_id):
        self.x("INSERT OR REPLACE INTO links(account_id, clinic_id, role, mis_id) VALUES(?,?,?,?)",
               (account_id, clinic_id, role, int(mis_id)))

    def links(self, account_id):
        return self.q("SELECT clinic_id, role, mis_id FROM links WHERE account_id=?", (account_id,))

    def accounts_for(self, clinic_id, role, mis_id):
        return [r["account_id"] for r in self.q(
            "SELECT account_id FROM links WHERE clinic_id=? AND role=? AND mis_id=?", (clinic_id, role, int(mis_id)))]

    # ---------- сессии ----------
    def new_session(self, account_id, access_ttl, refresh_ttl, family=None):
        family = family or secrets.token_hex(8)
        access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        now = time.time()
        self.x("INSERT INTO sessions VALUES(?,?,?,?,?,?,0)", (sha(access), account_id, "access", family, now + access_ttl, now))
        self.x("INSERT INTO sessions VALUES(?,?,?,?,?,?,0)", (sha(refresh), account_id, "refresh", family, now + refresh_ttl, now))
        return {"access_token": access, "refresh_token": refresh, "expires_in": access_ttl}

    def session(self, token, kind):
        s = self.one("SELECT * FROM sessions WHERE token_hash=? AND kind=?", (sha(token), kind))
        return s

    def revoke_family(self, family):
        self.x("UPDATE sessions SET revoked=1 WHERE family=?", (family,))

    def revoke_token(self, token):
        self.x("UPDATE sessions SET revoked=1 WHERE token_hash=?", (sha(token),))

    # ---------- ограничение попыток ----------
    def too_many(self, key, limit, window):
        now = time.time()
        self.x("DELETE FROM attempts WHERE ts < ?", (now - 86400,))
        n = self.one("SELECT COUNT(*) AS n FROM attempts WHERE key=? AND ts > ?", (key, now - window))["n"]
        return n >= limit

    def hit(self, key):
        self.x("INSERT INTO attempts VALUES(?,?)", (key, time.time()))

    def clear_hits(self, key):
        self.x("DELETE FROM attempts WHERE key=?", (key,))

    # ---------- прочее ----------
    def audit(self, account_id, role, clinic_id, action, obj=None, ip=None):
        self.x("INSERT INTO audit(ts, account_id, role, clinic_id, action, object, ip) VALUES(?,?,?,?,?,?,?)",
               (time.time(), account_id, role, clinic_id, action, obj, ip))

    def notify(self, account_id, role, clinic_id, title, body, ref=None):
        return self.x("INSERT INTO notifications(account_id, role, clinic_id, title, body, ref, created) VALUES(?,?,?,?,?,?,?)",
                      (account_id, role, clinic_id, title, body, ref, time.time()))

    def outbox_add(self, channel, phone, text):
        self.x("INSERT INTO outbox(channel, phone, text, created) VALUES(?,?,?,?)", (channel, phone, text, time.time()))

    def idem_get(self, key, account_id):
        r = self.one("SELECT response FROM idempotency WHERE key=? AND account_id=?", (key, account_id))
        return json.loads(r["response"]) if r else None

    def idem_put(self, key, account_id, response):
        self.x("INSERT OR IGNORE INTO idempotency VALUES(?,?,?,?)", (key, account_id, json.dumps(response, ensure_ascii=False), time.time()))

"""Клиент REST API MyDoc: очередь под лимит запросов и кэш."""
from __future__ import annotations
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

CACHE_TTL = {
    "branches": 600, "users": 600, "services": 600, "servicecategories": 600, "cashboxes": 600,
    "worktime": 120, "bookingservices": 60, "bookingstaff": 120, "bookingavailability": 15,
    "patients": 120, "journal": 10, "patient-seeing": 30, "journalpayments": 15,
}


class MisError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


class MyDocClient:
    def __init__(self, base_url: str, token: str, min_interval: float = 2.1, timeout: float = 20):
        self.base = base_url.rstrip("/")
        self._token = token
        self.min_interval = min_interval
        self.timeout = timeout
        self._lock = threading.Lock()
        self._last = 0.0
        self._cache: dict = {}
        self._cache_lock = threading.Lock()
        self.calls = 0

    def __repr__(self):  # токен в логи не попадает
        return f"MyDocClient({self.base}, token=***)"

    # ---------- низкий уровень ----------
    def _request(self, method: str, path: str, query: dict | None = None, body: dict | None = None):
        url = f"{self.base}/{path.lstrip('/')}"
        if query:
            url += "?" + urllib.parse.urlencode({k: v for k, v in query.items() if v not in (None, "")})
        data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
        for attempt in range(4):
            with self._lock:
                wait = self.min_interval - (time.monotonic() - self._last)
                if wait > 0:
                    time.sleep(wait)
                req = urllib.request.Request(url, data=data, method=method)
                req.add_header("Authorization", self._token)
                req.add_header("Accept", "application/json")
                if data is not None:
                    req.add_header("Content-Type", "application/json; charset=utf-8")
                try:
                    with urllib.request.urlopen(req, timeout=self.timeout) as r:
                        status, raw = r.status, r.read()
                except urllib.error.HTTPError as e:
                    status, raw = e.code, e.read()
                except urllib.error.URLError as e:
                    self._last = time.monotonic()
                    raise MisError(503, f"МИС недоступна: {e.reason}") from e
                finally:
                    self._last = time.monotonic()
                self.calls += 1
            if status == 429 and attempt < 3:
                time.sleep(max(self.min_interval, 1.0))
                continue
            break
        try:
            payload = json.loads(raw.decode() or "{}")
        except json.JSONDecodeError:
            raise MisError(502, f"МИС вернула не JSON (HTTP {status})")
        if status >= 400 or (isinstance(payload, dict) and payload.get("IsSuccess") is False):
            msg = payload.get("Error") if isinstance(payload, dict) else None
            raise MisError(status if status >= 400 else 422, msg or f"Ошибка МИС (HTTP {status})")
        return payload

    @staticmethod
    def data(payload):
        if isinstance(payload, dict):
            for k in ("Data", "data", "Items", "items", "Result", "result"):
                if k in payload:
                    return payload[k]
        return payload

    # ---------- кэш ----------
    def _ckey(self, path, query):
        return (path, tuple(sorted((query or {}).items())))

    def invalidate(self, *resources):
        with self._cache_lock:
            for k in list(self._cache):
                if k[0].split("/")[0] in resources:
                    del self._cache[k]

    def get(self, path: str, query: dict | None = None, cache: bool = True):
        resource = path.split("/")[0]
        ttl = CACHE_TTL.get(resource, 0) if cache else 0
        key = self._ckey(path, {k: str(v) for k, v in (query or {}).items()})
        if ttl:
            with self._cache_lock:
                hit = self._cache.get(key)
                if hit and hit[0] > time.monotonic():
                    return hit[1]
        payload = self._request("GET", path, query)
        if ttl:
            with self._cache_lock:
                self._cache[key] = (time.monotonic() + ttl, payload)
        return payload

    def list_all(self, path: str, query: dict | None = None, max_pages: int = 10, cache: bool = True):
        q = dict(query or {})
        out = []
        for _ in range(max_pages):
            try:
                p = self.get(path, q, cache=cache)
            except MisError as e:
                # МИС отвечает 404 «данные не найдены» на пустую выборку — для списка это просто пусто
                if e.status == 404 or "не найден" in (e.message or "").lower():
                    break
                raise
            rows = self.data(p) or []
            if isinstance(rows, dict):
                rows = [rows]
            out.extend(rows)
            pg = (p.get("Pagination") or p.get("pagination") or p) if isinstance(p, dict) else {}
            if isinstance(pg, dict) and pg.get("HasMore") and pg.get("NextCursor") not in (None, ""):
                q["cursor"] = pg["NextCursor"]
            elif isinstance(pg, dict) and pg.get("TotalPages") and int(q.get("page", 1)) < int(pg["TotalPages"]):
                q["page"] = int(q.get("page", 1)) + 1
            else:
                break
        return out

    def post(self, path, body):
        return self._request("POST", path, body=body)

    def patch(self, path, body):
        return self._request("PATCH", path, body=body)

    def delete(self, path, query=None):
        return self._request("DELETE", path, query=query)

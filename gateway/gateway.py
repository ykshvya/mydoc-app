#!/usr/bin/env python3
"""Шлюз MyDoc Mobile: вход, роли, проксирование МИС, протоколы."""
import argparse
import base64
import hashlib
import hmac
import datetime as dt
import html
import json
import os
import re
import secrets
import sys
import threading
import time
import traceback
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import pngs  # noqa: E402
import templates_data as T  # noqa: E402
import ai_triage  # noqa: E402
from mydoc_client import MisError, MyDocClient  # noqa: E402
from store import Store, gen_password, sha, verify_password  # noqa: E402

TZ = dt.timezone(dt.timedelta(hours=5))
STATUS_TEXT = {1: "Ожидает", 2: "Пришёл", 3: "Не пришёл", 4: "Подтверждена", 5: "Предоплата"}
ALLOWED_UPLOAD = {"image/jpeg", "image/png", "video/mp4", "application/pdf"}
MAX_BODY = 12 * 1024 * 1024
REQ_TIMEOUT = 20            # сек на чтение запроса: медленный клиент не держит поток вечно
IP_RATE = (int(os.environ.get("IP_RATE_PER_MIN", "240")), 60)  # запросов в минуту с одного IP
HTML_CSP = ("default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; "
            "form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
FILE_CSP = "default-src 'none'; img-src 'self'; media-src 'self'; sandbox"


def sniff_mime(blob: bytes):
    """Тип файла по первым байтам. Заявленному mime от клиента не верим."""
    if blob.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if blob.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if blob.startswith(b"%PDF-"):
        return "application/pdf"
    if len(blob) > 12 and blob[4:8] == b"ftyp":
        return "video/mp4"
    return None


class IpLimiter:
    """Скользящее окно в памяти: защита от перебора и флуда до любых запросов в БД."""

    def __init__(self, limit, window):
        self.limit, self.window = limit, window
        self.hits: dict = {}
        self.lock = threading.Lock()

    def allow(self, ip):
        now = time.time()
        with self.lock:
            q = [t for t in self.hits.get(ip, ()) if t > now - self.window]
            if len(q) >= self.limit:
                self.hits[ip] = q
                return False
            q.append(now)
            self.hits[ip] = q
            if len(self.hits) > 10000:  # не даём словарю разрастись
                self.hits = {k: v for k, v in self.hits.items() if v and v[-1] > now - self.window}
            return True


LIMITER = IpLimiter(*IP_RATE)


# ======================= конфигурация =======================

def load_env(path):
    if not os.path.exists(path):
        return
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())


class Config:
    def __init__(self):
        load_env(os.path.join(HERE, ".env"))
        # clinics.json — тестовые клиники эмулятора; clinics.real.json — реальные клиники MyDoc (CLINICS_FILE)
        with open(os.path.join(HERE, os.environ.get("CLINICS_FILE", "clinics.json")), encoding="utf-8") as f:
            self.clinics = {c["id"]: c for c in json.load(f)["clinics"]}
        for c in self.clinics.values():
            if c.get("name_env") and os.environ.get(c["name_env"]):
                c["name"] = os.environ[c["name_env"]]
        self.base_url = os.environ.get("MYDOC_BASE_URL", "http://127.0.0.1:8090/api")
        self.min_interval = float(os.environ.get("MYDOC_MIN_INTERVAL", "2.1"))
        self.db_path = os.environ.get("GATEWAY_DB", os.path.join(HERE, "gateway.sqlite3"))
        self.public_url = os.environ.get("GATEWAY_PUBLIC_URL", "http://127.0.0.1:8080").rstrip("/")
        self.access_ttl = int(os.environ.get("ACCESS_TTL", "900"))
        self.refresh_ttl = int(os.environ.get("REFRESH_TTL", str(30 * 86400)))
        self.cors = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
        self.admin_key = os.environ.get("ADMIN_KEY") or secrets.token_urlsafe(12)
        self.admin_remote = os.environ.get("ADMIN_ALLOW_REMOTE", "0") == "1"
        self.expo_push = os.environ.get("EXPO_PUSH", "0") == "1"
        self.otp_secret = (os.environ.get("OTP_SECRET") or secrets.token_hex(32)).encode()
        # демо-стенд для жюри: гостевой вход, входящие WhatsApp в приложении
        self.demo = os.environ.get("DEMO_MODE", "0") == "1"
        self.apk_url = os.environ.get("APK_URL", "")
        # за облачным балансировщиком реальный адрес клиента — в X-Forwarded-For
        self.trust_proxy = os.environ.get("TRUST_PROXY", "0") == "1"
        self.web_dir = os.environ.get("WEB_DIR", "")
        self.expo_dir = os.environ.get("EXPO_DIR", "")            # пакет для Expo Go (app/build_expo_go.sh)
        self.downloads_dir = os.environ.get("DOWNLOADS_DIR", "")  # mydoc.apk из GitHub Actions
        self.clients = {}
        for cid, c in self.clinics.items():
            token = os.environ.get(c["token_env"], "")
            base = os.environ.get(c.get("base_url_env", ""), "") or self.base_url
            if not token:
                print(f"[!] Нет токена {c['token_env']} для клиники {cid} — клиника отключена")
                continue
            self.clients[cid] = MyDocClient(base, token, self.min_interval)


CFG: Config = None  # type: ignore
DB: Store = None  # type: ignore


class HttpError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


# ======================= утилиты =======================

def norm_phone(v):
    d = re.sub(r"\D", "", str(v or ""))
    if len(d) == 11 and d[0] == "8":
        d = "7" + d[1:]
    if len(d) == 10:
        d = "7" + d
    if not re.fullmatch(r"7\d{10}", d):
        raise HttpError(422, "bad_phone", "Неверный номер телефона")
    return d


def mask_iin(iin):
    s = str(iin or "")
    return s[:4] + "•" * max(len(s) - 6, 0) + s[-2:] if len(s) >= 6 else s


def mask_phone(p):
    p = str(p or "")
    return f"+{p[0]} {p[1:4]} •••-••-{p[-2:]}" if len(p) == 11 else p


def to_sec(v):
    """Время из МИС: секунды от полуночи, «09:00», «09:00:00.000» или «2026-12-15 09:00:00»."""
    if v is None or v == "":
        return 0
    if isinstance(v, (int, float)):
        return int(v)
    s = str(v).strip()
    if re.fullmatch(r"\d+(\.\d+)?", s):
        return int(float(s))
    m = re.search(r"(\d{1,2}):(\d{2})(?::(\d{2}))?", s)
    if not m:
        raise ValueError(f"время в неизвестном формате: {s[:20]}")
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3) or 0)


def parse_day(v):
    """Дата из МИС: «2026-12-15», «2026-12-15 09:00:00», «15.12.2026» или unix-время."""
    if isinstance(v, (int, float)) or (isinstance(v, str) and v.strip().isdigit() and len(v.strip()) >= 9):
        return dt.datetime.fromtimestamp(int(v), TZ).date()
    s = str(v).strip()
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    m = re.match(r"(\d{2})\.(\d{2})\.(\d{4})", s)
    if m:
        return dt.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    raise ValueError(f"дата в неизвестном формате: {s[:20]}")


def iso_day(v):
    try:
        return parse_day(v).isoformat() if v else None
    except ValueError:
        return None


def money_num(v):
    """Сумма из МИС: число, «8000», «8000.00» или пусто → целые тенге."""
    try:
        return int(round(float(str(v).replace(",", ".").replace(" ", "")))) if v not in (None, "") else 0
    except ValueError:
        return 0


def rec_time(rec, key):
    """В API MyDoc timefrom/timeto — полные unix-метки; в старом формате — время суток при дне day."""
    v = rec.get(key)
    if isinstance(v, (int, float)) or (isinstance(v, str) and v.strip().isdigit()):
        if int(v) > 2 * 86400:
            return dt.datetime.fromtimestamp(int(v), TZ)
    d = parse_day(rec["day"])
    return dt.datetime(d.year, d.month, d.day, tzinfo=TZ) + dt.timedelta(seconds=to_sec(v))


def rec_start(rec):
    return rec_time(rec, "timefrom")


def rec_end(rec):
    return rec_time(rec, "timeto")


def now():
    return dt.datetime.now(TZ)


def iso(ts):
    return dt.datetime.fromtimestamp(ts, TZ).isoformat() if ts else None


def client(cid) -> MyDocClient:
    c = CFG.clients.get(cid)
    if not c:
        raise HttpError(404, "clinic_unavailable", "Клиника не подключена")
    return c


def mis(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except MisError as e:
        if e.status in (401, 403):
            raise HttpError(502, "mis_auth", "МИС отклонила запрос шлюза (проверьте токен и филиалы)")
        if e.status == 404:
            raise HttpError(404, "not_found", e.message)
        if e.status == 409:
            raise HttpError(409, "conflict", e.message)
        if e.status in (400, 422):
            raise HttpError(422, "mis_validation", e.message)
        if e.status == 429:
            raise HttpError(503, "mis_busy", "МИС перегружена, попробуйте через несколько секунд")
        raise HttpError(503, "mis_unavailable", e.message)


# ---------- справочники МИС (кэшируются в клиенте) ----------

def branches(cid):
    return mis(client(cid).list_all, "branches")


def branch_address(cid, b):
    """Адрес филиала: из настроек клиники, иначе из ответа МИС."""
    if not b:
        return ""
    return (CFG.clinics[cid].get("addresses", {}).get(str(b.get("id")))
            or b.get("address") or b.get("fact_address") or b.get("addr") or "")


def users_map(cid):
    return {int(u["id"]): u for u in mis(client(cid).list_all, "users")}


def services_map(cid):
    return {int(s["id"]): s for s in mis(client(cid).list_all, "services")}


def patients_by_ids(cid, ids):
    ids = sorted({int(i) for i in ids})
    if not ids:
        return {}
    rows = mis(client(cid).list_all, "patients", {"id": ",".join(map(str, ids))})
    found = {int(p["id"]): p for p in rows}
    for i in ids:  # если API не понимает список id — добираем по одному
        if i not in found:
            one = mis(client(cid).list_all, "patients", {"id": i})
            if one:
                found[i] = one[0]
    return found


def journal(cid, **filters):
    return mis(client(cid).list_all, "journal", filters)


def journal_rec(cid, jid):
    rows = journal(cid, id=int(jid))
    if not rows:
        raise HttpError(404, "not_found", "Запись не найдена")
    return rows[0]


def appt_out(cid, rec, umap=None, smap=None, bmap=None, extra=True):
    umap = umap or users_map(cid)
    smap = smap or services_map(cid)
    bmap = bmap or {int(b["id"]): b for b in branches(cid)}
    sids = [int(d["service_id"]) for d in rec.get("details", [])]
    svcs = [{"id": s, "name": smap.get(s, {}).get("name", f"Услуга {s}"),
             "cost": next((money_num(d.get("cost")) for d in rec.get("details", []) if int(d["service_id"]) == s), None)} for s in sids]
    start = rec_start(rec)
    out = {
        "id": int(rec["id"]), "clinic_id": cid, "clinic_name": CFG.clinics[cid]["name"],
        "branch": {"id": int(rec["branch_id"]), "name": bmap.get(int(rec["branch_id"]), {}).get("name", ""),
                   "address": branch_address(cid, bmap.get(int(rec["branch_id"]), {}))},
        "doctor": {"id": int(rec["master_id"]), "name": umap.get(int(rec["master_id"]), {}).get("fullname", "")},
        "services": svcs, "total_cost": sum((s["cost"] or 0) for s in svcs),
        "start": start.isoformat(), "end": rec_end(rec).isoformat(),
        "status_code": int(rec.get("status") or 0), "status": STATUS_TEXT.get(int(rec.get("status") or 0), ""),
        "cancelled": int(rec.get("rec_status", 1)) == 0, "past": start < now(),
        "from_app": rec.get("comment") == "Api",
    }
    if extra:
        p = DB.one("SELECT id, status FROM protocols WHERE clinic_id=? AND journal_id=?", (cid, int(rec["id"])))
        qn = DB.one("SELECT 1 FROM questionnaires WHERE clinic_id=? AND journal_id=?", (cid, int(rec["id"])))
        vs = DB.one("SELECT state FROM visit_state WHERE clinic_id=? AND journal_id=?", (cid, int(rec["id"])))
        out["protocol_status"] = p["status"] if p else None
        out["questionnaire_filled"] = bool(qn)
        out["visit_state"] = vs["state"] if vs else None
    return out


def notify_accounts(cid, role, mis_id, title, body, ref=None):
    for acc in DB.accounts_for(cid, role, mis_id):
        DB.notify(acc, role, cid, title, body, ref)
        send_push(acc)


def send_push(account_id):
    if not CFG.expo_push:
        return
    tokens = [r["token"] for r in DB.q("SELECT token FROM push_tokens WHERE account_id=?", (account_id,))]
    if not tokens:
        return
    msgs = [{"to": t, "title": "MyDoc", "body": "У вас новое уведомление", "sound": "default"} for t in tokens]

    def go():
        try:
            req = urllib.request.Request("https://exp.host/--/api/v2/push/send",
                                         data=json.dumps(msgs).encode(), method="POST",
                                         headers={"Content-Type": "application/json"})
            urllib.request.urlopen(req, timeout=10).read()
        except Exception as e:  # noqa: BLE001
            print("[push] ошибка отправки:", e)
    threading.Thread(target=go, daemon=True).start()


def whatsapp(phone, text):
    DB.outbox_add("whatsapp", phone, text)
    inst, tok = os.environ.get("GREEN_API_INSTANCE", ""), os.environ.get("GREEN_API_TOKEN", "")
    if not (inst and tok):
        # на демо-стенде текст виден в логах для проверки; с реальной МИС пароли в логи не пишем
        print(f"[WhatsApp → +{phone}] {text}" if CFG.demo or not os.environ.get("MYDOC_REAL") else
              f"[WhatsApp → …{phone[-4:]}] сообщение в очереди (Green API не настроен)")
        return
    # действующая интеграция клиники: Green API (https://green-api.com), отправка в фоне — запрос пациента не ждёт
    base = os.environ.get("GREEN_API_URL", "https://api.green-api.com").rstrip("/")

    def send():
        try:
            req = urllib.request.Request(f"{base}/waInstance{inst}/sendMessage/{tok}", method="POST",
                                         data=json.dumps({"chatId": f"{phone}@c.us", "message": text}).encode(),
                                         headers={"Content-Type": "application/json"})
            urllib.request.urlopen(req, timeout=15).read()
            print(f"[WhatsApp → …{phone[-4:]}] отправлено через Green API")
        except Exception as e:  # noqa: BLE001
            print(f"[!] Green API: {type(e).__name__}")
    threading.Thread(target=send, daemon=True).start()


# ======================= контекст запроса =======================

class Ctx:
    def __init__(self, h, method, path, query, body, params):
        self.h, self.method, self.path, self.query, self.body, self.params = h, method, path, query, body, params
        self.ip = h.client_ip()
        self.account = None
        self.role = None
        self.clinic = None
        self.mis_id = None

    def header(self, name):
        return self.h.headers.get(name)

    def audit(self, action, obj=None):
        DB.audit(self.account["id"] if self.account else None, self.role, self.clinic, action, obj, self.ip)


def authenticate(ctx: Ctx):
    auth = ctx.header("Authorization") or ""
    if not auth.startswith("Bearer "):
        raise HttpError(401, "unauthorized", "Требуется вход")
    s = DB.session(auth[7:].strip(), "access")
    if not s or s["revoked"] or s["expires"] < time.time():
        raise HttpError(401, "token_expired", "Сессия истекла")
    acc = DB.one("SELECT * FROM accounts WHERE id=?", (s["account_id"],))
    if not acc or acc["disabled"]:
        raise HttpError(401, "unauthorized", "Учётная запись недоступна")
    ctx.account = acc


def scope(ctx: Ctx, role, need_clinic=True, any_link_ok=False):
    links = DB.links(ctx.account["id"])
    if not any(l["role"] == role for l in links):
        raise HttpError(403, "forbidden_role", "Нет доступа для этой роли")
    ctx.role = role
    if not need_clinic:
        return
    cid = ctx.header("X-Clinic-Id")
    if not cid or cid not in CFG.clinics:
        raise HttpError(400, "clinic_required", "Не выбрана клиника")
    link = next((l for l in links if l["role"] == role and l["clinic_id"] == cid), None)
    if not link and not any_link_ok:
        raise HttpError(403, "forbidden_clinic", "Нет доступа к этой клинике")
    ctx.clinic = cid
    ctx.mis_id = int(link["mis_id"]) if link else None


def me_payload(acc):
    links = DB.links(acc["id"])
    roles = {"patient": [], "doctor": []}
    for l in links:
        if l["clinic_id"] in CFG.clinics:
            item = {"clinic_id": l["clinic_id"], "clinic_name": CFG.clinics[l["clinic_id"]]["name"]}
            if l["role"] == "doctor" and l["clinic_id"] in CFG.clients:
                try:  # ФИО врача из МИС — для профиля; список сотрудников закэширован
                    u = users_map(l["clinic_id"]).get(int(l["mis_id"]), {})
                    item.update(name=u.get("fullname") or "", position=u.get("position") or "")
                except HttpError:
                    pass
            roles[l["role"]].append(item)
    return {"account_id": acc["id"], "phone": acc["phone"], "roles": roles}


# ======================= авторизация =======================

def r_login(ctx):
    phone = norm_phone(ctx.body.get("phone"))
    password = str(ctx.body.get("password") or "")
    key_p, key_ip = f"login:{phone}", f"login-ip:{ctx.ip}"
    if DB.too_many(key_p, 5, 900) or DB.too_many(key_ip, 30, 900):
        raise HttpError(429, "too_many_attempts", "Слишком много попыток. Попробуйте через 15 минут")
    acc = DB.account_by_phone(phone)
    if not DB.check_password(acc, password) or acc["disabled"]:
        DB.hit(key_p)
        DB.hit(key_ip)
        DB.audit(acc["id"] if acc else None, None, None, "login_failed", phone[-4:], ctx.ip)
        raise HttpError(401, "bad_credentials", "Неверный номер или пароль")
    DB.clear_hits(key_p)
    DB.audit(acc["id"], None, None, "login", None, ctx.ip)
    return {**DB.new_session(acc["id"], CFG.access_ttl, CFG.refresh_ttl), "me": me_payload(acc)}


def find_patient_everywhere(phone):
    found = []
    for cid in CFG.clients:
        try:
            rows = mis(client(cid).list_all, "patients", {"phone": phone}, 1, False)
        except HttpError:
            continue
        for p in rows:
            if norm_phone(p.get("phone")) == phone:
                found.append((cid, int(p["id"])))
    return found


def r_request_password(ctx):
    phone = norm_phone(ctx.body.get("phone"))
    generic = {"message": "Если номер зарегистрирован в клинике, пароль придёт в WhatsApp"}
    if DB.too_many(f"pw:{phone}", 3, 3600) or DB.too_many(f"pw-ip:{ctx.ip}", 20, 3600):
        raise HttpError(429, "too_many_attempts", "Слишком много запросов. Попробуйте позже")
    DB.hit(f"pw:{phone}")
    DB.hit(f"pw-ip:{ctx.ip}")
    found = find_patient_everywhere(phone)
    if not found:
        return generic
    acc = DB.ensure_account(phone)
    for cid, pid in found:
        DB.link(acc["id"], cid, "patient", pid)
    pw = gen_password()
    DB.issue_password(acc["id"], pw)
    whatsapp(phone, f"MyDoc: ваш пароль для входа в приложение: {pw}. Никому его не сообщайте.")
    DB.audit(acc["id"], "patient", None, "password_issued", None, ctx.ip)
    return generic


def mis_create_patient(cid, fio, dob, sex, phone, iin, branch_id=None):
    """Карта пациента в МИС. Если ИИН уже есть, МИС вернёт существующий id (дублей не будет)."""
    c = CFG.clinics[cid]
    res = mis(client(cid).post, "patients", {
        "branch_id": int(branch_id or branches(cid)[0]["id"]), "source": c.get("source", 1),
        "country_id": c.get("country_id", 1), "cl_name": fio, "cl_dob": dob.strftime("%d.%m.%Y"),
        "cl_sex": sex, "cl_phone": phone, "cl_resident": 1, "cl_iin": iin})
    client(cid).invalidate("patients")
    return int(MyDocClient.data(res)["id"])


def r_register(ctx):
    b = ctx.body
    if not b.get("consent"):
        raise HttpError(422, "consent_required", "Нужно согласие на обработку персональных данных")
    phone = norm_phone(b.get("phone"))
    cid = b.get("clinic_id")
    if cid not in CFG.clients:
        raise HttpError(422, "bad_clinic", "Клиника не найдена")
    iin = re.sub(r"\D", "", str(b.get("iin") or ""))
    if len(iin) != 12:
        raise HttpError(422, "bad_iin", "ИИН должен содержать 12 цифр")
    fio = str(b.get("fio") or "").strip()
    if len(fio.split()) < 2:
        raise HttpError(422, "bad_fio", "Укажите фамилию и имя")
    dob = dt.date.fromisoformat(str(b.get("dob")))
    if DB.too_many(f"reg-ip:{ctx.ip}", 10, 3600):
        raise HttpError(429, "too_many_attempts", "Слишком много запросов")
    DB.hit(f"reg-ip:{ctx.ip}")
    pid = mis_create_patient(cid, fio, dob, int(b.get("sex") or 1), phone, iin, b.get("branch_id"))
    card = mis(client(cid).list_all, "patients", {"id": pid}, 1, False)
    card_phone = norm_phone(card[0]["phone"]) if card else phone
    acc = DB.ensure_account(card_phone)
    DB.link(acc["id"], cid, "patient", pid)
    pw = gen_password()
    DB.issue_password(acc["id"], pw)
    whatsapp(card_phone, f"MyDoc: ваш пароль для входа: {pw}")
    DB.audit(acc["id"], "patient", cid, "register", str(pid), ctx.ip)
    return {"message": "Пароль отправлен в WhatsApp на номер из карты пациента",
            "phone_hint": mask_phone(card_phone)}


def otp_hash(phone, code):
    # 6 цифр по SHA-256 перебираются за миллисекунды, поэтому HMAC с секретом сервера:
    # утечка базы не раскрывает действующие коды
    return hmac.new(CFG.otp_secret, f"{phone}:{code}".encode(), hashlib.sha256).hexdigest()


def r_otp_request(ctx):
    phone = norm_phone(ctx.body.get("phone"))
    generic = {"message": "Если номер принадлежит врачу, код придёт в WhatsApp"}
    if DB.too_many(f"otp:{phone}", 3, 600) or DB.too_many(f"otp-ip:{ctx.ip}", 20, 600):
        raise HttpError(429, "too_many_attempts", "Слишком много запросов. Попробуйте позже")
    DB.hit(f"otp:{phone}")
    DB.hit(f"otp-ip:{ctx.ip}")
    acc = DB.account_by_phone(phone)
    if not acc or not any(l["role"] == "doctor" for l in DB.links(acc["id"])):
        return generic
    code = f"{secrets.randbelow(10**6):06d}"
    DB.x("INSERT OR REPLACE INTO otps VALUES(?,?,?,0)", (phone, otp_hash(phone, code), time.time() + 300))
    whatsapp(phone, f"MyDoc: код для входа {code}. Действует 5 минут.")
    return generic


def r_otp_verify(ctx):
    phone = norm_phone(ctx.body.get("phone"))
    code = str(ctx.body.get("code") or "")
    o = DB.one("SELECT * FROM otps WHERE phone=?", (phone,))
    if not o or o["expires"] < time.time() or o["attempts"] >= 5:
        raise HttpError(401, "bad_code", "Код неверный или истёк")
    if not hmac.compare_digest(otp_hash(phone, code), o["code_hash"]):
        DB.x("UPDATE otps SET attempts=attempts+1 WHERE phone=?", (phone,))
        raise HttpError(401, "bad_code", "Код неверный или истёк")
    DB.x("DELETE FROM otps WHERE phone=?", (phone,))
    acc = DB.account_by_phone(phone)
    DB.audit(acc["id"], "doctor", None, "login_otp", None, ctx.ip)
    return {**DB.new_session(acc["id"], CFG.access_ttl, CFG.refresh_ttl), "me": me_payload(acc)}


def r_refresh(ctx):
    tok = str(ctx.body.get("refresh_token") or "")
    s = DB.session(tok, "refresh")
    if not s:
        raise HttpError(401, "bad_refresh", "Сессия недействительна")
    if s["revoked"]:
        DB.revoke_family(s["family"])  # повторное использование = кража токена
        DB.audit(s["account_id"], None, None, "refresh_reuse_detected", None, ctx.ip)
        raise HttpError(401, "bad_refresh", "Сессия отозвана, войдите заново")
    if s["expires"] < time.time():
        raise HttpError(401, "bad_refresh", "Сессия истекла")
    DB.revoke_token(tok)
    DB.x("UPDATE sessions SET revoked=1 WHERE family=? AND kind='access'", (s["family"],))
    acc = DB.one("SELECT * FROM accounts WHERE id=?", (s["account_id"],))
    return {**DB.new_session(acc["id"], CFG.access_ttl, CFG.refresh_ttl, s["family"]), "me": me_payload(acc)}


def r_logout(ctx):
    auth = (ctx.header("Authorization") or "")[7:].strip()
    s = DB.session(auth, "access")
    if s:
        DB.revoke_family(s["family"])
    return {"ok": True}


def r_me(ctx):
    return me_payload(ctx.account)


def r_push_register(ctx):
    token = str(ctx.body.get("token") or "")
    if not token.startswith("ExponentPushToken["):
        raise HttpError(422, "bad_token", "Неверный push-токен")
    DB.x("INSERT OR REPLACE INTO push_tokens VALUES(?,?,?)", (ctx.account["id"], token, ctx.body.get("platform")))
    return {"ok": True}


def r_notifications(ctx):
    role = ctx.query.get("role")
    sql = "SELECT * FROM notifications WHERE account_id=?"
    args = [ctx.account["id"]]
    if role in ("patient", "doctor"):
        sql += " AND role=?"
        args.append(role)
    rows = DB.q(sql + " ORDER BY id DESC LIMIT 100", tuple(args))
    for r in rows:
        r["created"] = iso(r["created"])
        r["clinic_name"] = CFG.clinics.get(r["clinic_id"], {}).get("name")
    return {"items": rows, "unread": sum(1 for r in rows if not r["read"])}


def r_notifications_read(ctx):
    DB.x("UPDATE notifications SET read=1 WHERE account_id=?", (ctx.account["id"],))
    return {"ok": True}


def r_public_clinics(ctx):
    return {"items": [{"id": cid, "name": CFG.clinics[cid]["name"]} for cid in CFG.clients]}


def r_clinics(ctx):
    out = []
    for cid in CFG.clients:
        out.append({"id": cid, "name": CFG.clinics[cid]["name"],
                    "branches": [{"id": int(b["id"]), "name": b["name"],
                                  "address": branch_address(cid, b)} for b in branches(cid)]})
    return {"items": out}


# ======================= пациент =======================

def r_p_clinics(ctx):
    scope(ctx, "patient", need_clinic=False)
    return {"items": [r for r in me_payload(ctx.account)["roles"]["patient"]]}


def r_p_profile(ctx):
    scope(ctx, "patient")
    p = mis(client(ctx.clinic).list_all, "patients", {"id": ctx.mis_id})
    if not p:
        raise HttpError(404, "not_found", "Карточка не найдена")
    p = p[0]
    ctx.audit("view_own_profile")
    return {"fio": p.get("fio"), "dob": p.get("dob"), "sex": p.get("sex"), "phone": mask_phone(p.get("phone")),
            "iin": mask_iin(p.get("iin")), "address": p.get("address"), "send_notice": p.get("send_notice")}


def r_p_booking_services(ctx):
    scope(ctx, "patient", any_link_ok=True)
    bid = int(ctx.query.get("branch_id") or 0)
    d = MyDocClient.data(mis(client(ctx.clinic).get, "bookingservices", {"branch_id": bid}))
    return {"categories": d.get("categories", []), "items": [
        {"id": int(s["id"]), "name": s["name"], "cost": s.get("cost"), "duration_min": int(float(s.get("duration") or 0)) // 60,
         "first_date": iso_day(s.get("first_date")), "category_id": s.get("category_id")} for s in d.get("services", [])]}


def r_p_booking_staff(ctx):
    scope(ctx, "patient", any_link_ok=True)
    q = {"branch_id": int(ctx.query.get("branch_id") or 0), "service_ids": int(ctx.query.get("service_id") or 0)}
    rows = MyDocClient.data(mis(client(ctx.clinic).get, "bookingstaff", q)) or []
    return {"items": [{"id": int(s["id"]), "name": s["fullname"], "position": s.get("position"),
                       "rating": s.get("rating"), "cost": s.get("cost")} for s in rows]}


def r_p_booking_slots(ctx):
    scope(ctx, "patient", any_link_ok=True)
    q = {"branch_id": int(ctx.query.get("branch_id") or 0), "service_ids": int(ctx.query.get("service_id") or 0),
         "staff_id": int(ctx.query.get("staff_id") or 0), "datetime": ctx.query.get("date")}
    d = MyDocClient.data(mis(client(ctx.clinic).get, "bookingavailability", q))
    return {"date": iso_day(d.get("date")), "available_dates": [x for x in map(iso_day, d.get("available_dates") or []) if x],
            "slots": [{"time": s.get("from_time") or f"{s['from'] // 3600:02d}:{s['from'] % 3600 // 60:02d}"} for s in d.get("slots", [])]}


_catalog = {}            # clinic_id -> {"at": time, "items": [...]} или {"building": True}
_catalog_lock = threading.Lock()
CATALOG_TTL = 1800


def build_catalog(cid):
    """Все специалисты клиники из онлайн-записи МИС: врач → специальность, филиалы, услуги с ценами."""
    cli = client(cid)
    docs = {}
    for br in branches(cid):
        bid = int(br["id"])
        svcs = MyDocClient.data(mis(cli.get, "bookingservices", {"branch_id": bid})).get("services", [])
        for sv in svcs:
            staff = MyDocClient.data(mis(cli.get, "bookingstaff", {"branch_id": bid, "service_ids": int(sv["id"])})) or []
            for u in staff:
                d = docs.setdefault(int(u["id"]), {"id": int(u["id"]), "name": u.get("fullname", ""),
                                                   "position": (u.get("position") or "").strip() or "Специалист",
                                                   "branches": {}, "services": {}})
                d["branches"][bid] = br.get("name", "")
                d["services"].setdefault(int(sv["id"]), {"id": int(sv["id"]), "name": sv.get("name", ""),
                                                         "cost": u.get("cost") or sv.get("cost"), "branch_id": bid,
                                                         "first_date": iso_day(sv.get("first_date"))})
    out = []
    for d in docs.values():
        out.append({**d, "branches": [{"id": k, "name": v} for k, v in d["branches"].items()],
                    "services": sorted(d["services"].values(), key=lambda x: x["name"])})
    return sorted(out, key=lambda x: (x["position"].lower(), x["name"]))


def warm_catalog(cid):
    with _catalog_lock:
        cur = _catalog.get(cid)
        if cur and (cur.get("building") or time.time() - cur.get("at", 0) < CATALOG_TTL):
            return
        _catalog[cid] = {**(cur or {}), "building": True}

    def run():
        try:
            items = build_catalog(cid)
            _catalog[cid] = {"at": time.time(), "items": items}
        except Exception as e:  # noqa: BLE001 — каталог перестроится при следующем запросе
            print(f"[!] Каталог врачей {cid}: {e}")
            _catalog[cid] = {k: v for k, v in (_catalog.get(cid) or {}).items() if k != "building"}
    threading.Thread(target=run, daemon=True).start()


def r_p_doctors(ctx):
    scope(ctx, "patient", any_link_ok=True)
    warm_catalog(ctx.clinic)
    cur = _catalog.get(ctx.clinic) or {}
    if "items" not in cur:
        return {"ready": False, "items": []}
    return {"ready": True, "items": cur["items"]}


def r_p_ai_triage(ctx):
    """ИИ-навигатор: жалоба → специальность из каталога клиники → реальные врачи с ближайшей записью."""
    scope(ctx, "patient", any_link_ok=True)
    text = str(ctx.body.get("text") or "").strip()
    if len(text) < 3:
        raise HttpError(422, "empty", "Опишите, что беспокоит")
    key = f"ai:{ctx.account['id']}"
    if DB.too_many(key, 20, 3600):
        raise HttpError(429, "too_many_attempts", "Слишком много запросов. Попробуйте через час")
    DB.hit(key)
    warm_catalog(ctx.clinic)
    for _ in range(50):  # каталог собирается из МИС в фоне; обычно он уже готов
        if "items" in (_catalog.get(ctx.clinic) or {}):
            break
        time.sleep(0.5)
    items = (_catalog.get(ctx.clinic) or {}).get("items") or []
    # выбираем не должность, а услугу: в МИС терапевтом может работать врач с другой должностью
    by_service = {}
    for d in items:
        for sv in d["services"]:
            by_service.setdefault(sv["name"], []).append((d, sv))
    opts = sorted(by_service)[:150]
    res = ai_triage.triage(text, opts) if opts else {"specialty": None, "reason": "", "urgent": ai_triage.is_urgent(text),
                                                       "prepare": [], "source": "rules"}
    docs = []
    for d, sv in by_service.get(res.get("specialty"), []):
        docs.append({**d, "service": sv})
    docs.sort(key=lambda d: d["service"].get("first_date") or "9999")
    ctx.audit("ai_triage", res.get("source"))  # текст жалобы в журнал не пишем
    return {**res, "doctors": docs[:5]}


def r_d_ai_brief(ctx):
    """ИИ-подготовка врача к приёму по анкете пациента."""
    scope(ctx, "doctor")
    rec = doctor_record(ctx, ctx.params["id"])
    key = f"aib:{ctx.account['id']}"
    if DB.too_many(key, 60, 3600):
        raise HttpError(429, "too_many_attempts", "Слишком много запросов. Попробуйте позже")
    DB.hit(key)
    qn = DB.one("SELECT values_json FROM questionnaires WHERE clinic_id=? AND journal_id=?", (ctx.clinic, int(rec["id"])))
    answers = json.loads(qn["values_json"]) if qn else {}
    smap = services_map(ctx.clinic)
    service = ", ".join(smap.get(int(d["service_id"]), {}).get("name", "") for d in rec.get("details", []))
    hist, visits = [], []
    try:
        for r in journal(ctx.clinic, patient_id=int(rec["patient_id"])):
            if int(r["id"]) == int(rec["id"]) or int(float(r.get("rec_status") or 1)) == 0:
                continue
            names = [smap.get(int(d["service_id"]), {}).get("name", "") for d in r.get("details", [])]
            hist += [n for n in names if n]
            if rec_start(r) < now():
                visits.append((rec_start(r), ", ".join(n for n in names if n)))
    except HttpError:
        pass
    visits.sort()
    ctx.audit("ai_brief", str(rec["id"]))
    return ai_triage.brief(answers, service, hist, [(d.strftime("%d.%m.%Y"), n) for d, n in visits])


def ensure_patient_card(ctx):
    if ctx.mis_id:
        return ctx.mis_id
    src = next((l for l in DB.links(ctx.account["id"]) if l["role"] == "patient"), None)
    p = mis(client(src["clinic_id"]).list_all, "patients", {"id": src["mis_id"]})[0]
    c = CFG.clinics[ctx.clinic]
    res = mis(client(ctx.clinic).post, "patients", {
        "branch_id": int(ctx.body["branch_id"]), "source": c.get("source", 1), "country_id": c.get("country_id", 1),
        "cl_name": p["fio"], "cl_dob": parse_day(p["dob"]).strftime("%d.%m.%Y"), "cl_sex": p.get("sex", 1),
        "cl_phone": p["phone"], "cl_resident": p.get("resident", 1), "cl_iin": p.get("iin")})
    pid = int(MyDocClient.data(res)["id"])
    DB.link(ctx.account["id"], ctx.clinic, "patient", pid)
    ctx.mis_id = pid
    return pid


def r_p_appointment_create(ctx):
    scope(ctx, "patient", any_link_ok=True)
    key = ctx.header("Idempotency-Key")
    if not key or len(key) < 8:
        raise HttpError(400, "idempotency_required", "Нужен заголовок Idempotency-Key")
    prev = DB.idem_get(f"book:{ctx.clinic}:{key}", ctx.account["id"])
    if prev:
        return prev
    b = ctx.body
    pid = ensure_patient_card(ctx)
    c = CFG.clinics[ctx.clinic]
    res = mis(client(ctx.clinic).post, "appointments", {
        "branch_id": int(b["branch_id"]), "master_id": int(b["staff_id"]), "service_ids": [int(b["service_id"])],
        "day": str(b["date"]), "time_from": str(b["time"]), "country_id": c.get("country_id", 1),
        "source": c.get("source", 1), "cl_id": pid})
    d = MyDocClient.data(res)
    client(ctx.clinic).invalidate("journal", "bookingavailability", "bookingservices")
    rec = journal_rec(ctx.clinic, d["id"])
    out = appt_out(ctx.clinic, rec)
    when = rec_start(rec).strftime("%d.%m %H:%M")
    DB.notify(ctx.account["id"], "patient", ctx.clinic, "Запись создана", f"{when}, {out['doctor']['name']}", f"appt:{d['id']}")
    whatsapp(ctx.account["phone"], f"{CFG.clinics[ctx.clinic]['name']}: вы записаны на {when}, {out['doctor']['name']}. "
                                   f"Перенести или отменить можно в приложении MyDoc.")
    notify_accounts(ctx.clinic, "doctor", int(b["staff_id"]), "Новая запись",
                    f"{when}, пациент {short_name_from_id(ctx.clinic, pid)}", f"appt:{d['id']}")
    ctx.audit("appointment_create", str(d["id"]))
    DB.idem_put(f"book:{ctx.clinic}:{key}", ctx.account["id"], out)
    return out


def short_name_from_id(cid, pid):
    p = patients_by_ids(cid, [pid]).get(int(pid))
    if not p:
        return ""
    parts = p["fio"].split()
    return parts[0] + (" " + " ".join(x[0] + "." for x in parts[1:3]) if len(parts) > 1 else "")


def own_record(ctx, jid):
    rec = journal_rec(ctx.clinic, jid)
    if int(rec["patient_id"]) != ctx.mis_id:
        raise HttpError(404, "not_found", "Запись не найдена")  # 404, а не 403: не подтверждаем существование
    return rec


def r_p_appointments(ctx):
    scope(ctx, "patient")
    scope_q = ctx.query.get("scope", "upcoming")
    rows = journal(ctx.clinic, patient_id=ctx.mis_id)
    umap, smap = users_map(ctx.clinic), services_map(ctx.clinic)
    bmap = {int(b["id"]): b for b in branches(ctx.clinic)}
    items = [appt_out(ctx.clinic, r, umap, smap, bmap) for r in rows]
    if scope_q == "upcoming":
        items = [a for a in items if not a["past"] and not a["cancelled"]]
        items.sort(key=lambda a: a["start"])
    else:
        items = [a for a in items if a["past"] or a["cancelled"]]
        items.sort(key=lambda a: a["start"], reverse=True)
    return {"items": items}


def r_p_appointment(ctx):
    scope(ctx, "patient")
    rec = own_record(ctx, ctx.params["id"])
    out = appt_out(ctx.clinic, rec)
    p = DB.one("SELECT * FROM protocols WHERE clinic_id=? AND journal_id=? AND status='signed'", (ctx.clinic, int(rec["id"])))
    out["protocol"] = protocol_out(p) if p else None
    out["files"] = files_for(ctx.clinic, ctx.mis_id, journal_id=int(rec["id"]))
    pays = mis(client(ctx.clinic).list_all, "journalpayments", {"record_id": int(rec["id"])})
    out["paid"] = sum(int(x.get("money", 0)) for x in pays if int(x.get("status", 1)) == 1)
    out["can_cancel"] = can_cancel(ctx.clinic, rec)
    ctx.audit("view_appointment", str(rec["id"]))
    return out


def can_cancel(cid, rec):
    if int(rec.get("rec_status", 1)) == 0:
        return False
    hours = CFG.clinics[cid].get("cancel_before_hours", 2)
    return rec_start(rec) - now() >= dt.timedelta(hours=hours)


def r_p_appointment_cancel(ctx):
    scope(ctx, "patient")
    rec = own_record(ctx, ctx.params["id"])
    if not can_cancel(ctx.clinic, rec):
        h = CFG.clinics[ctx.clinic].get("cancel_before_hours", 2)
        raise HttpError(409, "too_late", f"Отменить можно не позднее чем за {h} ч до приёма")
    mis(client(ctx.clinic).delete, f"appointments/{int(rec['id'])}",
        {"branch_id": int(rec["branch_id"]), "calling_res": 1, "comment": "Отмена пациентом в приложении"})
    client(ctx.clinic).invalidate("journal", "bookingavailability", "bookingservices")
    when = rec_start(rec).strftime("%d.%m %H:%M")
    DB.notify(ctx.account["id"], "patient", ctx.clinic, "Запись отменена", when, f"appt:{rec['id']}")
    notify_accounts(ctx.clinic, "doctor", int(rec["master_id"]), "Запись отменена", f"{when}", f"appt:{rec['id']}")
    ctx.audit("appointment_cancel", str(rec["id"]))
    return {"ok": True}


def r_p_appointment_move(ctx):
    scope(ctx, "patient")
    rec = own_record(ctx, ctx.params["id"])
    if not can_cancel(ctx.clinic, rec):
        raise HttpError(409, "too_late", "Перенести уже нельзя — слишком близко к приёму")
    body = {"day": str(ctx.body["date"]), "time_from": str(ctx.body["time"]), "master_id": int(rec["master_id"]),
            "service_ids": [int(d["service_id"]) for d in rec.get("details", [])]}
    mis(client(ctx.clinic).patch, f"appointments/{int(rec['id'])}", body)
    client(ctx.clinic).invalidate("journal", "bookingavailability")
    rec = journal_rec(ctx.clinic, rec["id"])
    when = rec_start(rec).strftime("%d.%m %H:%M")
    DB.notify(ctx.account["id"], "patient", ctx.clinic, "Запись перенесена", f"Новое время: {when}", f"appt:{rec['id']}")
    notify_accounts(ctx.clinic, "doctor", int(rec["master_id"]), "Запись перенесена", f"Новое время: {when}", f"appt:{rec['id']}")
    ctx.audit("appointment_move", str(rec["id"]))
    return appt_out(ctx.clinic, rec)


def r_p_questionnaire_get(ctx):
    scope(ctx, "patient")
    rec = own_record(ctx, ctx.params["id"])
    r = DB.one("SELECT values_json FROM questionnaires WHERE clinic_id=? AND journal_id=?", (ctx.clinic, int(rec["id"])))
    return {"form": T.QUESTIONNAIRE, "values": json.loads(r["values_json"]) if r else {}}


def r_p_questionnaire_put(ctx):
    scope(ctx, "patient")
    rec = own_record(ctx, ctx.params["id"])
    if rec_start(rec) < now() - dt.timedelta(hours=1):
        raise HttpError(409, "too_late", "Анкету можно заполнить только до приёма")
    vals = {f["key"]: str(ctx.body.get("values", {}).get(f["key"], ""))[:2000] for f in T.QUESTIONNAIRE["fields"]}
    if not vals["complaints"].strip():
        raise HttpError(422, "required", "Опишите, что вас беспокоит")
    DB.x("INSERT OR REPLACE INTO questionnaires VALUES(?,?,?,?,?)",
         (ctx.clinic, int(rec["id"]), ctx.mis_id, json.dumps(vals, ensure_ascii=False), time.time()))
    notify_accounts(ctx.clinic, "doctor", int(rec["master_id"]), "Анкета перед приёмом",
                    f"Пациент заполнил анкету к приёму {rec_start(rec).strftime('%d.%m %H:%M')}", f"appt:{rec['id']}")
    ctx.audit("questionnaire_save", str(rec["id"]))
    return {"ok": True}


def protocol_out(p, with_template=True):
    t = T.by_id(p["template_id"])
    out = {"id": p["id"], "journal_id": p["journal_id"], "template_id": p["template_id"],
           "template_name": t["name"] if t else p["template_id"], "values": json.loads(p["values_json"]),
           "status": p["status"], "version": p["version"], "doctor_name": p.get("doctor_name"),
           "updated": iso(p["updated"]), "signed_at": iso(p["signed_at"]), "mis_sync": p.get("mis_sync")}
    if with_template and t:
        out["template"] = T.public(t)
    if p["status"] == "signed":
        out["signature_url"] = f"/v1/assets/{p['clinic_id']}/{p['doctor_mis_id']}/signature"
        out["stamp_url"] = f"/v1/assets/{p['clinic_id']}/{p['doctor_mis_id']}/stamp"
    return out


def r_p_records(ctx):
    scope(ctx, "patient")
    umap = users_map(ctx.clinic)
    local = DB.q("SELECT * FROM protocols WHERE clinic_id=? AND patient_id=? AND status='signed' ORDER BY signed_at DESC",
                 (ctx.clinic, ctx.mis_id))
    seeing = mis(client(ctx.clinic).list_all, "patient-seeing", {"patient_id": ctx.mis_id})
    items = [{"kind": "protocol", "id": p["id"], "title": T.by_id(p["template_id"])["name"], "date": iso(p["signed_at"]),
              "doctor": p["doctor_name"], "journal_id": p["journal_id"]} for p in local]
    for s in seeing:
        items.append({"kind": "visit", "id": int(s["id"]), "title": (s.get("details") or [{}])[0].get("group_name", "Приём"),
                      "date": str(s.get("create_date")), "doctor": umap.get(int(s.get("user_id") or 0), {}).get("fullname", ""),
                      "details": [{"name": d.get("group_name"), "text": d.get("data")} for d in s.get("details", [])]})
    items.sort(key=lambda x: x["date"] or "", reverse=True)
    ctx.audit("view_records")
    return {"items": items}


def r_p_protocol(ctx):
    scope(ctx, "patient")
    p = DB.one("SELECT * FROM protocols WHERE id=? AND clinic_id=? AND patient_id=? AND status='signed'",
               (int(ctx.params["id"]), ctx.clinic, ctx.mis_id))
    if not p:
        raise HttpError(404, "not_found", "Протокол не найден")
    ctx.audit("view_protocol", str(p["id"]))
    out = protocol_out(p)
    out["files"] = files_for(ctx.clinic, ctx.mis_id, journal_id=p["journal_id"])
    return out


def files_for(cid, pid, journal_id=None, unlinked=False, published_only=True):
    sql = "SELECT id, journal_id, kind, title, mime, content, source, created FROM files WHERE clinic_id=? AND patient_id=?"
    args = [cid, pid]
    if journal_id is not None:
        sql += " AND journal_id=?"
        args.append(journal_id)
    if unlinked:
        sql += " AND journal_id IS NULL"
    if published_only:
        sql += " AND published=1"
    rows = DB.q(sql + " ORDER BY created DESC", tuple(args))
    for r in rows:
        r["url"] = f"/v1/files/{r['id']}"
        r["created"] = iso(r["created"])
        r["content"] = json.loads(r["content"]) if r["content"] else None
    return rows


def r_p_documents(ctx):
    scope(ctx, "patient")
    return {"items": files_for(ctx.clinic, ctx.mis_id)}


def pay_date(v):
    """Дата платежа для приложения в ISO: из unix-метки или строки МИС."""
    if v in (None, ""):
        return ""
    if isinstance(v, (int, float)) or str(v).strip().isdigit():
        return dt.datetime.fromtimestamp(int(v), TZ).isoformat()
    sv = str(v).strip()
    if re.match(r"\d{2}\.\d{2}\.\d{4}", sv):
        d = parse_day(sv)
        t = re.search(r"(\d{1,2}):(\d{2})", sv[10:])
        return dt.datetime(d.year, d.month, d.day, int(t.group(1)) if t else 0, int(t.group(2)) if t else 0, tzinfo=TZ).isoformat()
    return sv.replace(" ", "T")


def r_p_payments(ctx):
    scope(ctx, "patient")
    pays = mis(client(ctx.clinic).list_all, "journalpayments", {"client_id": ctx.mis_id})
    paid_by_rec = {}
    for p in pays:
        if int(float(p.get("status") or 1)) == 1:
            paid_by_rec[int(p.get("record_id") or 0)] = paid_by_rec.get(int(p.get("record_id") or 0), 0) + money_num(p.get("money"))
    recs = journal(ctx.clinic, patient_id=ctx.mis_id)
    umap, smap = users_map(ctx.clinic), services_map(ctx.clinic)
    bmap = {int(b["id"]): b for b in branches(ctx.clinic)}
    due = []
    for r in recs:
        a = appt_out(ctx.clinic, r, umap, smap, bmap, extra=False)
        if a["cancelled"]:
            continue
        paid = paid_by_rec.get(a["id"], 0)
        if a["total_cost"] > paid and not a["past"]:
            due.append({"appointment": a, "amount": a["total_cost"] - paid})
    history = [{"id": int(p["id"]), "amount": money_num(p.get("money")), "date": pay_date(p.get("date")),
                "record_id": p.get("record_id"),
                "status": "оплачено" if int(float(p.get("status") or 1)) == 1 else "отменено"} for p in pays]
    return {"due": due, "history": sorted(history, key=lambda x: x["date"], reverse=True)}


def r_p_pay(ctx):
    scope(ctx, "patient")
    rec = own_record(ctx, ctx.params["id"])
    a = appt_out(ctx.clinic, rec, extra=False)
    existing = DB.one("SELECT * FROM pay_sessions WHERE clinic_id=? AND journal_id=? AND status='new'", (ctx.clinic, a["id"]))
    token = existing["token"] if existing else secrets.token_urlsafe(16)
    if not existing:
        DB.x("INSERT INTO pay_sessions VALUES(?,?,?,?,?,?,?,?,?)",
             (token, ctx.clinic, a["id"], ctx.mis_id, a["branch"]["id"], a["doctor"]["id"], a["total_cost"], "new", time.time()))
    ctx.audit("payment_start", str(a["id"]))
    return {"pay_url": f"{CFG.public_url}/pay/{token}", "amount": a["total_cost"]}


def r_p_bonuses(ctx):
    scope(ctx, "patient")
    return {"available": False, "clinic_id": ctx.clinic,
            "reason": "В текущем API MyDoc нет метода бонусов. Раздел подключится, когда метод появится."}


# ======================= врач =======================

def r_d_clinics(ctx):
    scope(ctx, "doctor", need_clinic=False)
    return {"items": me_payload(ctx.account)["roles"]["doctor"]}


def r_d_schedule(ctx):
    scope(ctx, "doctor")
    day = ctx.query.get("date") or now().date().isoformat()
    rows = [r for r in journal(ctx.clinic, master_id=ctx.mis_id, day=day) if int(r.get("rec_status", 1)) == 1]
    if ctx.query.get("branch_id"):
        rows = [r for r in rows if int(r["branch_id"]) == int(ctx.query["branch_id"])]
    pats = patients_by_ids(ctx.clinic, [r["patient_id"] for r in rows])
    umap, smap = users_map(ctx.clinic), services_map(ctx.clinic)
    bmap = {int(b["id"]): b for b in branches(ctx.clinic)}
    items = []
    for r in sorted(rows, key=lambda r: rec_start(r)):
        a = appt_out(ctx.clinic, r, umap, smap, bmap)
        p = pats.get(int(r["patient_id"]), {})
        a["patient"] = {"id": int(r["patient_id"]), "fio": p.get("fio", ""), "dob": p.get("dob")}
        items.append(a)
    wt = mis(client(ctx.clinic).list_all, "worktime", {"user_id": ctx.mis_id, "day": day})
    ctx.audit("view_schedule", day)
    return {"date": day, "items": items,
            "worktime": [{"branch_id": w["branch_id"], "from": iso(w["time_from"]), "to": iso(w["time_to"])} for w in wt]}


def doctor_can_see(ctx, pid):
    rows = journal(ctx.clinic, patient_id=int(pid), master_id=ctx.mis_id)
    if not rows:
        raise HttpError(404, "not_found", "Пациент не найден")
    return rows


def doctor_record(ctx, jid):
    rec = journal_rec(ctx.clinic, jid)
    if int(rec["master_id"]) != ctx.mis_id:
        raise HttpError(404, "not_found", "Запись не найдена")
    return rec


def r_d_patient(ctx):
    scope(ctx, "doctor")
    pid = int(ctx.params["pid"])
    doctor_can_see(ctx, pid)
    p = mis(client(ctx.clinic).list_all, "patients", {"id": pid})
    if not p:
        raise HttpError(404, "not_found", "Пациент не найден")
    p = p[0]
    ctx.audit("view_patient_card", str(pid))
    age = None
    if p.get("dob"):
        b = parse_day(p["dob"])
        t = now().date()
        age = t.year - b.year - ((t.month, t.day) < (b.month, b.day))
    return {"id": pid, "fio": p.get("fio"), "dob": p.get("dob"), "age": age, "sex": p.get("sex"),
            "phone": p.get("phone"), "iin": p.get("iin"), "address": p.get("address")}


def r_d_patient_history(ctx):
    scope(ctx, "doctor")
    pid = int(ctx.params["pid"])
    doctor_can_see(ctx, pid)
    umap, smap = users_map(ctx.clinic), services_map(ctx.clinic)
    bmap = {int(b["id"]): b for b in branches(ctx.clinic)}
    visits = [appt_out(ctx.clinic, r, umap, smap, bmap) for r in journal(ctx.clinic, patient_id=pid)]
    visits.sort(key=lambda a: a["start"], reverse=True)
    protos = [protocol_out(p, with_template=False) for p in DB.q(
        "SELECT * FROM protocols WHERE clinic_id=? AND patient_id=? AND status='signed' ORDER BY signed_at DESC", (ctx.clinic, pid))]
    seeing = mis(client(ctx.clinic).list_all, "patient-seeing", {"patient_id": pid})
    mis_visits = [{"id": int(s["id"]), "date": str(s.get("create_date")),
                   "doctor": umap.get(int(s.get("user_id") or 0), {}).get("fullname", ""),
                   "details": [{"name": d.get("group_name"), "text": d.get("data")} for d in s.get("details", [])]} for s in seeing]
    ctx.audit("view_patient_history", str(pid))
    return {"visits": visits, "protocols": protos, "mis_records": mis_visits,
            "files": files_for(ctx.clinic, pid, published_only=False)}


def r_d_templates(ctx):
    scope(ctx, "doctor")
    return {"items": [T.public(t) for t in T.TEMPLATES]}


def r_d_protocol_get(ctx):
    scope(ctx, "doctor")
    rec = doctor_record(ctx, ctx.params["id"])
    p = DB.one("SELECT * FROM protocols WHERE clinic_id=? AND journal_id=?", (ctx.clinic, int(rec["id"])))
    if p:
        out = protocol_out(p)
    else:
        smap = services_map(ctx.clinic)
        sname = " ".join(smap.get(int(d["service_id"]), {}).get("name", "") for d in rec.get("details", []))
        tid = ctx.query.get("template_id") or T.guess_for_service(sname)
        t = T.by_id(tid) or T.TEMPLATES[0]
        qn = DB.one("SELECT values_json FROM questionnaires WHERE clinic_id=? AND journal_id=?", (ctx.clinic, int(rec["id"])))
        qv = json.loads(qn["values_json"]) if qn else {}
        values, prefilled = {}, []
        for s in t["sections"]:
            for f in s["fields"]:
                src = f.get("prefill_from")
                if src and qv.get(src):
                    values[f["key"]] = qv[src]
                    prefilled.append(f["key"])
        out = {"id": None, "journal_id": int(rec["id"]), "template_id": t["id"], "template_name": t["name"],
               "template": T.public(t), "values": values, "status": "new", "version": 0, "prefilled": prefilled}
    out["patient_id"] = int(rec["patient_id"])
    out["files"] = files_for(ctx.clinic, int(rec["patient_id"]), journal_id=int(rec["id"]), published_only=False)
    ctx.audit("open_protocol", str(rec["id"]))
    return out


def validate_values(t, values, strict):
    errors = {}
    clean = {}
    for s in t["sections"]:
        for f in s["fields"]:
            k = f["key"]
            v = values.get(k)
            empty = v in (None, "", [])
            if empty:
                if strict and f.get("required"):
                    errors[k] = "Обязательное поле"
                continue
            try:
                if f["type"] == "number":
                    v = float(str(v).replace(",", "."))
                    if ("min" in f and v < f["min"]) or ("max" in f and v > f["max"]):
                        errors[k] = f"Допустимо {f.get('min')}–{f.get('max')}"
                elif f["type"] == "select":
                    if v not in f["options"]:
                        errors[k] = "Выберите значение из списка"
                elif f["type"] == "date":
                    dt.date.fromisoformat(str(v)[:10])
                    v = str(v)[:10]
                elif f["type"] == "list":
                    items = []
                    for i, it in enumerate(v if isinstance(v, list) else []):
                        row = {sf["key"]: str(it.get(sf["key"], "")).strip()[:500] for sf in f["item_fields"]}
                        if strict and any(sf.get("required") and not row[sf["key"]] for sf in f["item_fields"]):
                            errors[f"{k}.{i}"] = "Заполните обязательные поля назначения"
                        items.append(row)
                    v = items
                elif f["type"] == "media":
                    v = [str(x) for x in (v if isinstance(v, list) else [])][:50]
                elif f["type"] == "checkbox":
                    v = bool(v)
                else:
                    v = str(v).strip()[:5000]
                    if f.get("pattern") and v and not re.fullmatch(f["pattern"], v):
                        errors[k] = f"Формат: {f.get('hint', 'неверный')}"
            except (ValueError, TypeError):
                errors[k] = "Неверное значение"
            clean[k] = v
    return clean, errors


def r_d_protocol_put(ctx):
    scope(ctx, "doctor")
    rec = doctor_record(ctx, ctx.params["id"])
    b = ctx.body
    t = T.by_id(b.get("template_id"))
    if not t:
        raise HttpError(422, "bad_template", "Шаблон не найден")
    sign = b.get("action") == "sign"
    values, errors = validate_values(t, b.get("values") or {}, strict=sign)
    if errors:
        raise HttpError(422, "validation", json.dumps(errors, ensure_ascii=False))
    p = DB.one("SELECT * FROM protocols WHERE clinic_id=? AND journal_id=?", (ctx.clinic, int(rec["id"])))
    ts = time.time()
    doc_name = users_map(ctx.clinic).get(ctx.mis_id, {}).get("fullname", "")
    if p:
        if p["status"] == "signed":
            raise HttpError(409, "signed", "Протокол уже подписан. Изменения — через дополнение")
        if int(b.get("version", -1)) != p["version"]:
            raise HttpError(409, "version_conflict", "Протокол изменён на другом устройстве. Обновите и повторите")
        DB.x("UPDATE protocols SET template_id=?, values_json=?, status=?, version=version+1, updated=?, signed_at=? WHERE id=?",
             (t["id"], json.dumps(values, ensure_ascii=False), "signed" if sign else "draft", ts, ts if sign else None, p["id"]))
        pid = p["id"]
    else:
        pid = DB.x("INSERT INTO protocols(clinic_id, journal_id, patient_id, doctor_mis_id, doctor_name, template_id, values_json,"
                   " status, version, created, updated, signed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                   (ctx.clinic, int(rec["id"]), int(rec["patient_id"]), ctx.mis_id, doc_name, t["id"],
                    json.dumps(values, ensure_ascii=False), "signed" if sign else "draft", 1, ts, ts, ts if sign else None))
    DB.x("INSERT OR REPLACE INTO visit_state VALUES(?,?,?,?)", (ctx.clinic, int(rec["id"]), "done" if sign else "in_progress", ts))
    if sign:
        notify_accounts(ctx.clinic, "patient", int(rec["patient_id"]), "Заключение готово",
                        f"Врач {doc_name} подписал заключение по приёму {rec_start(rec).strftime('%d.%m')}", f"protocol:{pid}")
    ctx.audit("protocol_sign" if sign else "protocol_save", f"{rec['id']}:{pid}")
    return protocol_out(DB.one("SELECT * FROM protocols WHERE id=?", (pid,)))


def r_d_visit_state(ctx):
    scope(ctx, "doctor")
    rec = doctor_record(ctx, ctx.params["id"])
    state = ctx.body.get("state")
    if state not in ("in_progress", "done", "no_show"):
        raise HttpError(422, "bad_state", "Неверный статус")
    DB.x("INSERT OR REPLACE INTO visit_state VALUES(?,?,?,?)", (ctx.clinic, int(rec["id"]), state, time.time()))
    ctx.audit("visit_state", f"{rec['id']}:{state}")
    return {"ok": True, "state": state}


def r_d_upload(ctx):
    scope(ctx, "doctor")
    rec = doctor_record(ctx, ctx.params["id"])
    mime = ctx.body.get("mime")
    if mime not in ALLOWED_UPLOAD:
        raise HttpError(422, "bad_mime", "Допустимы JPEG, PNG, MP4, PDF")
    try:
        blob = base64.b64decode(ctx.body.get("data") or "", validate=True)
    except ValueError:
        raise HttpError(422, "bad_data", "Файл повреждён")
    if not blob or len(blob) > 8 * 1024 * 1024:
        raise HttpError(422, "too_big", "Файл пустой или больше 8 МБ")
    if sniff_mime(blob) != mime:
        ctx.audit("upload_rejected", f"{rec['id']}:declared={mime}")
        raise HttpError(422, "bad_mime", "Содержимое файла не совпадает с его типом")
    fid = "f_" + secrets.token_hex(8)
    DB.x("INSERT INTO files(id, clinic_id, patient_id, journal_id, kind, title, mime, blob, source, published, created)"
         " VALUES(?,?,?,?,?,?,?,?,?,?,?)",
         (fid, ctx.clinic, int(rec["patient_id"]), int(rec["id"]), "video" if mime == "video/mp4" else "image",
          str(ctx.body.get("title") or "Снимок исследования")[:200], mime, blob, "app", 1, time.time()))
    ctx.audit("file_upload", f"{rec['id']}:{fid}")
    return {"id": fid, "url": f"/v1/files/{fid}"}


# ======================= файлы и подписи =======================

def r_file(ctx):
    f = DB.one("SELECT * FROM files WHERE id=?", (ctx.params["id"],))
    if not f:
        raise HttpError(404, "not_found", "Файл не найден")
    links = DB.links(ctx.account["id"])
    allowed = any(l["role"] == "patient" and l["clinic_id"] == f["clinic_id"] and int(l["mis_id"]) == f["patient_id"]
                  and f["published"] for l in links)
    if not allowed:
        for l in links:
            if l["role"] == "doctor" and l["clinic_id"] == f["clinic_id"]:
                if journal(f["clinic_id"], patient_id=f["patient_id"], master_id=int(l["mis_id"])):
                    allowed = True
                    break
    if not allowed:
        raise HttpError(404, "not_found", "Файл не найден")
    DB.audit(ctx.account["id"], None, f["clinic_id"], "file_download", f["id"], ctx.ip)
    if f["blob"] is None:
        return ("json", {"title": f["title"], "content": json.loads(f["content"] or "null")})
    return ("raw", f["mime"], f["blob"])


DL_LINKS: dict = {}


def r_file_link(ctx):
    res = r_file(ctx)  # те же проверки прав
    tok = secrets.token_urlsafe(24)
    now_ = time.time()
    for k in [k for k, v in DL_LINKS.items() if v[0] < now_]:
        DL_LINKS.pop(k, None)
    DL_LINKS[tok] = (now_ + 120, ctx.params["id"])
    for k, (exp, _) in list(DL_LINKS.items()):
        if exp < time.time():
            DL_LINKS.pop(k, None)
    return {"url": f"{CFG.public_url}/dl/{tok}", "expires_in": 120, "kind": res[0]}


def page_download(tok):
    item = DL_LINKS.pop(tok, None)
    if not item or item[0] < time.time():
        return None
    return DB.one("SELECT * FROM files WHERE id=?", (item[1],))


def r_asset(ctx):
    cid, did, kind = ctx.params["cid"], int(ctx.params["did"]), ctx.params["kind"]
    if kind not in ("signature", "stamp") or not any(l["clinic_id"] == cid for l in DB.links(ctx.account["id"])):
        raise HttpError(404, "not_found", "Нет изображения")
    a = DB.one("SELECT png FROM doctor_assets WHERE clinic_id=? AND doctor_mis_id=? AND kind=?", (cid, did, kind))
    if not a:
        raise HttpError(404, "not_found", "Нет изображения")
    return ("raw", "image/png", a["png"])


# ======================= страница оплаты (эмуляция Kaspi) =======================

def page_pay(token, confirm=False):
    s = DB.one("SELECT * FROM pay_sessions WHERE token=?", (token,))
    if not s:
        return 404, "<h2>Платёж не найден</h2>"
    c = CFG.clinics[s["clinic_id"]]
    cash = c.get("cash_by_branch", {}).get(str(s["branch_id"]))
    if cash is None:
        # реальная клиника без настроенной кассы: платёж в учёт клиники не проводим
        return 200, ("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
                     "<body style='font-family:system-ui;max-width:420px;margin:40px auto;padding:0 20px;text-align:center'>"
                     f"<h2>Оплата {s['amount']} ₸</h2><p>Онлайн-оплата для этой клиники подключается через Kaspi MyDoc. "
                     "Сейчас оплатить можно в клинике.</p>")
    if confirm and s["status"] == "new":
        mis(client(s["clinic_id"]).post, "payments", {
            "number": f"app-{token}", "branch_id": s["branch_id"], "cl_id": s["patient_id"], "record_id": s["journal_id"],
            "cash_id": cash, "master_id": s["master_id"], "isProduct": 0, "money": s["amount"],
            "reservdate": now().date().isoformat()})
        client(s["clinic_id"]).invalidate("journalpayments", "journal")
        DB.x("UPDATE pay_sessions SET status='paid' WHERE token=?", (token,))
        notify_accounts(s["clinic_id"], "patient", s["patient_id"], "Оплата прошла", f"{s['amount']} ₸", f"appt:{s['journal_id']}")
        s = DB.one("SELECT * FROM pay_sessions WHERE token=?", (token,))
    clinic = html.escape(CFG.clinics[s["clinic_id"]]["name"])
    if s["status"] == "paid":
        body = (f"<h2>✅ Оплачено {s['amount']} ₸</h2><p>{clinic}</p><p>Вернитесь в приложение MyDoc.</p>"
                + ("<p><a href='/'>Открыть веб-версию</a></p>" if CFG.web_dir else ""))
    else:
        body = (f"<p class=m>Демо-оплата. В продакшене здесь открывается Kaspi Pay через действующую интеграцию MyDoc.</p>"
                f"<h2>{s['amount']} ₸</h2><p>{clinic}</p>"
                f"<form method=post action='/pay/{html.escape(token)}/confirm'><button>Оплатить</button></form>")
    return 200, f"""<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>
<title>Оплата</title><style>body{{font-family:system-ui;max-width:420px;margin:40px auto;padding:0 20px;text-align:center}}
button{{background:#f14635;color:#fff;border:0;border-radius:12px;padding:16px 40px;font-size:18px}}.m{{color:#888;font-size:13px}}</style>{body}"""


# ======================= админка (эмуляция десктопной МИС) =======================

def page_admin(ctx):
    days = [(now().date() + dt.timedelta(days=i)).isoformat() for i in range(-1, 4)]
    parts = []
    for cid in CFG.clients:
        try:
            recs = [r for r in journal(cid) if iso_day(r["day"]) in days]
            umap = users_map(cid)
            pats = patients_by_ids(cid, [r["patient_id"] for r in recs])
            smap = services_map(cid)
        except HttpError as e:
            parts.append(f"<h2>{html.escape(CFG.clinics[cid]['name'])}</h2><p class=err>{html.escape(e.message)}</p>")
            continue
        rows = []
        for r in sorted(recs, key=lambda r: rec_start(r)):
            p = DB.one("SELECT status FROM protocols WHERE clinic_id=? AND journal_id=?", (cid, int(r["id"])))
            cancelled = int(r.get("rec_status", 1)) == 0
            rows.append(
                f"<tr class='{'x' if cancelled else ''}'><td>{r['id']}</td><td>{rec_start(r).strftime('%Y-%m-%d %H:%M')}</td>"
                f"<td>{html.escape(pats.get(int(r['patient_id']), {}).get('fio', str(r['patient_id'])))}</td>"
                f"<td>{html.escape(umap.get(int(r['master_id']), {}).get('fullname', ''))}</td>"
                f"<td>{html.escape(', '.join(smap.get(int(d['service_id']), {}).get('name', '') for d in r.get('details', [])))}</td>"
                f"<td>{'отменена' if cancelled else STATUS_TEXT.get(int(r.get('status') or 0), '')}</td>"
                f"<td>{'<b class=app>приложение</b>' if r.get('comment') == 'Api' else ''}</td>"
                f"<td>{('<b class=ok>подписан</b>' if p and p['status'] == 'signed' else 'черновик') if p else ''}</td></tr>")
        parts.append(f"<h2>{html.escape(CFG.clinics[cid]['name'])}</h2><table><tr><th>ID</th><th>Время</th><th>Пациент</th>"
                     f"<th>Врач</th><th>Услуга</th><th>Статус</th><th>Источник</th><th>Протокол</th></tr>{''.join(rows)}</table>")
    protos = DB.q("SELECT * FROM protocols ORDER BY updated DESC LIMIT 10")
    prow = "".join(
        f"<tr><td>{p['clinic_id']}</td><td>{p['journal_id']}</td><td>{html.escape(T.by_id(p['template_id'])['name'])}</td>"
        f"<td>{p['status']}</td><td>v{p['version']}</td><td>{iso(p['updated'])[11:19]}</td>"
        f"<td><details><summary>значения</summary><pre>{html.escape(json.dumps(json.loads(p['values_json']), ensure_ascii=False, indent=1))}</pre></details></td></tr>"
        for p in protos)
    outbox = "".join(f"<tr><td>{iso(o['created'])[11:19]}</td><td>+{o['phone']}</td><td>{html.escape(o['text'])}</td></tr>"
                     for o in DB.q("SELECT * FROM outbox ORDER BY id DESC LIMIT 10"))
    audit = "".join(f"<tr><td>{iso(a['ts'])[11:19]}</td><td>{a['account_id'] or ''}</td><td>{a['role'] or ''}</td>"
                    f"<td>{a['clinic_id'] or ''}</td><td>{html.escape(a['action'])}</td><td>{html.escape(a['object'] or '')}</td></tr>"
                    for a in DB.q("SELECT * FROM audit ORDER BY id DESC LIMIT 25"))
    calls = " · ".join(f"{cid}: {c.calls} запросов к API" for cid, c in CFG.clients.items())
    return f"""<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=5><title>MyDoc — МИС</title>
<style>body{{font-family:system-ui;margin:24px;color:#1d2433}}table{{border-collapse:collapse;width:100%;margin-bottom:18px;font-size:13px}}
td,th{{border-bottom:1px solid #e3e7ef;padding:6px;text-align:left}}th{{background:#f4f6fb}}tr.x td{{color:#aaa;text-decoration:line-through}}
.app{{background:#e8f0ff;color:#2156d6;padding:2px 6px;border-radius:6px}}.ok{{color:#14864d}}.err{{color:#c00}}
pre{{white-space:pre-wrap;font-size:11px}}h1 small{{font-size:13px;color:#888;font-weight:400}}</style>
<h1>MyDoc — журнал записей <small>данные из API МИС · обновление каждые 5 с · {calls}</small></h1>
{''.join(parts)}<h2>Протоколы из приложения</h2><table><tr><th>Клиника</th><th>Запись</th><th>Шаблон</th><th>Статус</th>
<th>Версия</th><th>Изменён</th><th></th></tr>{prow}</table>
<h2>WhatsApp (Green API, эмуляция)</h2><table>{outbox}</table>
<h2>Аудит доступа к данным</h2><table><tr><th>Время</th><th>Учётка</th><th>Роль</th><th>Клиника</th><th>Действие</th><th>Объект</th></tr>{audit}</table>"""


# ======================= маршрутизация =======================

# ======================= Expo Go и APK =======================
# Expo Go открывает самостоятельно размещённый проект по ссылке exps://<стенд>/expo:
# запрашивает манифест по протоколу expo-updates, затем JS-пакет и ресурсы. Подпись не нужна.

_expo_cache = {}


def b64url_sha256(data):
    return base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode().rstrip("=")


def safe_join(root, rel):
    root = os.path.realpath(root)
    full = os.path.realpath(os.path.join(root, rel.lstrip("/")))
    return full if full.startswith(root + os.sep) and os.path.isfile(full) else None


def expo_ready():
    return bool(CFG.expo_dir) and os.path.isfile(os.path.join(CFG.expo_dir, "metadata.json")) \
        and os.path.isfile(os.path.join(CFG.expo_dir, "expoConfig.json"))


def expo_manifest(platform):
    if platform in _expo_cache:
        return _expo_cache[platform]
    with open(os.path.join(CFG.expo_dir, "metadata.json"), encoding="utf-8") as f:
        meta = json.load(f)
    with open(os.path.join(CFG.expo_dir, "expoConfig.json"), encoding="utf-8") as f:
        conf = json.load(f)
    fm = meta["fileMetadata"][platform]
    base = CFG.public_url + "/expo/"

    def asset(rel, ext, launch=False):
        with open(os.path.join(CFG.expo_dir, rel), "rb") as fh:
            data = fh.read()
        a = {"hash": b64url_sha256(data), "key": hashlib.md5(data).hexdigest(),  # noqa: S324 — ключ, не защита
             "contentType": "application/javascript" if launch else WEB_TYPES.get("." + ext, "application/octet-stream"),
             "url": base + rel.replace(os.sep, "/")}
        if not launch:
            a["fileExtension"] = "." + ext
        return a, data

    launch, bundle = asset(fm["bundle"], "js", launch=True)
    assets = [asset(x["path"], x["ext"])[0] for x in fm.get("assets", [])]
    import uuid
    created = dt.datetime.fromtimestamp(os.path.getmtime(os.path.join(CFG.expo_dir, fm["bundle"])), dt.timezone.utc)
    m = {"id": str(uuid.uuid5(uuid.NAMESPACE_URL, launch["hash"])),
         # строго как Date.toISOString(): миллисекунды, а не микросекунды — iOS-клиент разбирает дату жёстко
         "createdAt": created.strftime("%Y-%m-%dT%H:%M:%S.") + f"{created.microsecond // 1000:03d}Z",
         "runtimeVersion": f"exposdk:{conf.get('sdkVersion', '')}",
         "launchAsset": launch, "assets": assets, "metadata": {},
         # поля как у опубликованного обновления; без expoGo — иначе Expo Go считает проект сервером разработки
         "extra": {"eas": {}, "expoClient": {**conf, "hostUri": CFG.public_url.split("://", 1)[-1] + "/expo"},
                   "scopeKey": "@anonymous/mydoc-mobile-" + str(uuid.uuid5(uuid.NAMESPACE_DNS, "mydoc-mobile"))}}
    _expo_cache[platform] = m
    return m


def apk_file():
    return safe_join(CFG.downloads_dir, "mydoc.apk") if CFG.downloads_dir else None


def install_page():
    host = CFG.public_url.split("://", 1)[-1]
    exps = f"exps://{host}/expo"
    apk = apk_file()
    android = ('<a class="btn" href="/download/mydoc.apk">Скачать APK для Android</a>'
               f'<p class="sub">{os.path.getsize(apk) // (1024 * 1024)} МБ. При установке разрешите «установку из этого источника».</p>'
               if apk else '<p class="sub">APK собирается. Загляните через 20 минут или откройте веб-версию.</p>')
    ios = (f'<a class="btn" href="{html.escape(exps)}">Открыть в Expo Go</a>'
           f'<img src="/qr-ios.png" alt="QR-код для Expo Go" width="220" height="220" style="display:block;margin:14px auto 0">'
           f'<p class="sub">На компьютере: наведите камеру iPhone на QR-код.</p>'
           f'<p class="sub">Сначала установите Expo Go из App Store, затем нажмите кнопку на iPhone. '
           f'Или в Expo Go: Enter URL manually → <code>{html.escape(exps)}</code></p>'
           if expo_ready() else '<p class="sub">Пакет для Expo Go готовится. Пока откройте веб-версию.</p>')
    return f"""<!doctype html><html lang=ru><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>
<title>MyDoc — установить</title><style>
body{{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background:#F2F4F8;color:#0E1A2B;margin:0;padding:32px 20px;line-height:1.5}}
.w{{max-width:520px;margin:0 auto}}h1{{font-size:32px;letter-spacing:-1px;margin:0 0 20px}}
.c{{background:#fff;border-radius:22px;padding:22px;margin-bottom:14px}}h2{{font-size:19px;margin:0 0 12px}}
.btn{{display:flex;align-items:center;justify-content:center;height:52px;border-radius:16px;background:#2340D9;color:#fff;font-weight:700;text-decoration:none}}
.btn.g{{background:#EAEDFF;color:#1A2FA8}}.sub{{color:#5B6577;font-size:14px;margin:10px 0 0}}code{{background:#EAEDFF;padding:2px 6px;border-radius:6px;word-break:break-all}}
</style><div class=w><h1>MyDoc Mobile</h1>
<div class=c><h2>Android</h2>{android}</div>
<div class=c><h2>iPhone</h2>{ios}</div>
<div class=c><h2>Любой телефон или компьютер</h2><a class="btn g" href="/">Открыть веб-версию</a></div></div></html>"""


# ======================= демо-стенд для жюри =======================
# Включается только при DEMO_MODE=1. Каждый проверяющий получает свою карту пациента,
# поэтому люди не мешают друг другу и не делят один пароль.

GUESTS = [("Ахметова", "Айдана", 2), ("Ким", "Мария", 2), ("Нурланов", "Даурен", 1), ("Смагулова", "Асель", 2),
          ("Иванов", "Тимур", 1), ("Жумабаев", "Олжас", 1), ("Петренко", "Алина", 2), ("Сейткали", "Арман", 1),
          ("Омарова", "Дана", 2), ("Ли", "Виктор", 1), ("Абенова", "Жанар", 2), ("Козлов", "Илья", 1)]
DEMO_DOCTOR_PHONE = "77020000001"
_demo_slot_cache = {}


def need_demo():
    if not CFG.demo:
        raise HttpError(404, "not_found", "Нет такого метода")


def r_public_config(ctx):
    return {"demo": CFG.demo, "apk_url": CFG.apk_url or ("/download/mydoc.apk" if apk_file() else None),
            "expo_go": expo_ready()}


def demo_identity():
    rnd = secrets.SystemRandom()
    for _ in range(20):
        phone = "7779" + "".join(str(rnd.randrange(10)) for _ in range(7))
        if not DB.account_by_phone(phone):
            break
    else:
        raise HttpError(503, "busy", "Попробуйте ещё раз")
    surname, name, sex = rnd.choice(GUESTS)
    dob = dt.date(rnd.randrange(1970, 2004), rnd.randrange(1, 13), rnd.randrange(1, 29))
    century = (3 if dob.year < 2000 else 5) + (1 if sex == 2 else 0)
    iin = dob.strftime("%y%m%d") + str(century) + "".join(str(rnd.randrange(10)) for _ in range(5))
    return phone, f"{surname} {name}", dob, sex, iin


def demo_book(cid, pid):
    """Ближайший свободный приём у демо-врача, чтобы в кабинете врача сразу была запись проверяющего."""
    cli = client(cid)
    if cid not in _demo_slot_cache:
        doctor = next((l["mis_id"] for l in DB.links(DB.account_by_phone(DEMO_DOCTOR_PHONE)["id"])
                       if l["clinic_id"] == cid and l["role"] == "doctor"), None)
        for br in branches(cid):
            svcs = MyDocClient.data(mis(cli.get, "bookingservices", {"branch_id": int(br["id"])})).get("services", [])
            for sv in svcs:
                staff = MyDocClient.data(mis(cli.get, "bookingstaff", {"branch_id": int(br["id"]), "service_ids": int(sv["id"])})) or []
                if any(int(x["id"]) == doctor for x in staff):
                    _demo_slot_cache[cid] = (int(br["id"]), int(sv["id"]), doctor)
                    break
            if cid in _demo_slot_cache:
                break
    if cid not in _demo_slot_cache:
        return None
    br, sv, doc = _demo_slot_cache[cid]
    q = {"branch_id": br, "service_ids": sv, "staff_id": doc}
    d = MyDocClient.data(mis(cli.get, "bookingavailability", q))
    soon = now() + dt.timedelta(minutes=50)
    for day in [d.get("date")] + list(d.get("available_dates") or []):
        if not day:
            continue
        dd = MyDocClient.data(mis(cli.get, "bookingavailability", {**q, "datetime": day}))
        for sl in dd.get("slots", []):
            t = sl.get("from_time") or f"{sl['from'] // 3600:02d}:{sl['from'] % 3600 // 60:02d}"
            if dt.datetime.fromisoformat(f"{day}T{t}") < soon.replace(tzinfo=None):
                continue
            c = CFG.clinics[cid]
            res = mis(cli.post, "appointments", {"branch_id": br, "master_id": doc, "service_ids": [sv], "day": day,
                                                 "time_from": t, "country_id": c.get("country_id", 1),
                                                 "source": c.get("source", 1), "cl_id": pid})
            cli.invalidate("journal", "bookingavailability", "bookingservices")
            return day, t, int(MyDocClient.data(res)["id"])
    return None


def demo_files(acc_id, cid, pid):
    """Гостю демо-стенда кладём анализ и снимок, чтобы разделы «Анализы» и «Снимки» не были пустыми."""
    lab = json.dumps([
        {"name": "Гемоглобин", "value": "132", "unit": "г/л", "ref": "120–140", "flag": ""},
        {"name": "Лейкоциты", "value": "9,8", "unit": "×10⁹/л", "ref": "4,0–9,0", "flag": "high"},
        {"name": "Глюкоза", "value": "5,1", "unit": "ммоль/л", "ref": "3,9–6,1", "flag": ""},
        {"name": "СОЭ", "value": "17", "unit": "мм/ч", "ref": "2–15", "flag": "high"}], ensure_ascii=False)
    t = time.time() - 3 * 86400
    for f in ((f"dlab{acc_id}", "lab", "Общий анализ крови", "application/json", None, lab, "lab"),
              (f"dimg{acc_id}", "image", "УЗИ органов брюшной полости", "image/png", pngs.ultrasound(1), None, "server")):
        DB.x("INSERT OR REPLACE INTO files(id, clinic_id, patient_id, journal_id, kind, title, mime, blob, content, source,"
             " published, created) VALUES(?,?,?,?,?,?,?,?,?,?,1,?)", (f[0], cid, pid, None, *f[1:], t))


def r_demo_start(ctx):
    need_demo()
    if DB.too_many(f"demo-ip:{ctx.ip}", 30, 3600):
        raise HttpError(429, "too_many_attempts", "Слишком много демо-входов с этого адреса. Попробуйте через час")
    DB.hit(f"demo-ip:{ctx.ip}")
    if ctx.body.get("role") == "doctor":
        acc = DB.account_by_phone(DEMO_DOCTOR_PHONE)
        DB.audit(acc["id"], "doctor", None, "demo_login", None, ctx.ip)
        return {**DB.new_session(acc["id"], CFG.access_ttl, CFG.refresh_ttl), "me": me_payload(acc),
                "demo": {"name": "Ахметов Ерлан Серикович", "phone": DEMO_DOCTOR_PHONE, "password": "doctor123"}}
    if DB.one("SELECT COUNT(*) AS n FROM accounts")["n"] > 5000:
        raise HttpError(503, "demo_full", "Демо-стенд переполнен, сообщите команде")
    phone, fio, dob, sex, iin = demo_identity()
    acc = DB.ensure_account(phone)
    for cid in CFG.clients:
        DB.link(acc["id"], cid, "patient", mis_create_patient(cid, fio, dob, sex, phone, iin))
    pw = gen_password()
    DB.set_password(acc["id"], pw)
    whatsapp(phone, f"MyDoc: ваш пароль для входа в приложение: {pw}. Никому его не сообщайте.")
    first = next(iter(CFG.clients), None)
    try:
        booked = demo_book(first, next(l["mis_id"] for l in DB.links(acc["id"]) if l["clinic_id"] == first)) if first else None
    except HttpError:
        booked = None
    if booked:
        day, t, jid = booked
        when = dt.date.fromisoformat(day).strftime("%d.%m") + " " + t
        DB.notify(acc["id"], "patient", first, "Запись создана", f"{when}, Ахметов Ерлан Серикович", f"appt:{jid}")
        whatsapp(phone, f"{CFG.clinics[first]['name']}: вы записаны на {when} к терапевту. Заполните анкету перед приёмом в приложении MyDoc.")
        notify_accounts(first, "doctor", _demo_slot_cache[first][2], "Новая запись", f"{when}, пациент {fio}", f"appt:{jid}")
    if first:
        demo_files(acc["id"], first, next(l["mis_id"] for l in DB.links(acc["id"]) if l["clinic_id"] == first))
    DB.audit(acc["id"], "patient", None, "demo_guest", phone[-4:], ctx.ip)
    return {**DB.new_session(acc["id"], CFG.access_ttl, CFG.refresh_ttl), "me": me_payload(acc),
            "demo": {"name": fio, "phone": phone, "password": pw}}


def r_demo_inbox(ctx):
    need_demo()
    rows = DB.q("SELECT channel, text, created FROM outbox WHERE phone=? ORDER BY id DESC LIMIT 50", (ctx.account["phone"],))
    return {"items": [{"channel": r["channel"], "text": r["text"], "at": iso(r["created"])} for r in rows]}


def jury_page():
    with open(os.path.join(HERE, "jury.html"), encoding="utf-8") as f:
        page = f.read()
    apk = '<a class="btn ghost" href="/install">Android (APK) и iPhone (Expo Go)</a>'
    return page.replace("{{APK}}", apk)


WEB_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
             ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
             ".ico": "image/x-icon", ".ttf": "font/ttf", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2",
             ".map": "application/json", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8"}
_web_csp = None


def web_csp():
    """CSP для веб-версии: скрипты только свои; встроенные — по sha256, которые считаем из index.html при старте."""
    global _web_csp
    if _web_csp is None:
        inline = []
        try:
            with open(os.path.join(CFG.web_dir, "index.html"), encoding="utf-8") as f:
                for m in re.finditer(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", f.read(), re.S):
                    if m.group(1).strip():
                        inline.append("'sha256-" + base64.b64encode(hashlib.sha256(m.group(1).encode()).digest()).decode() + "'")
        except OSError:
            pass
        _web_csp = ("default-src 'self'; script-src 'self' " + " ".join(inline) + "; style-src 'self' 'unsafe-inline'; "
                    "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; "
                    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
    return _web_csp


def web_file(path):
    """Файл веб-сборки по пути запроса (или index.html для маршрутов приложения). Выход за папку невозможен."""
    if not CFG.web_dir:
        return None
    root = os.path.realpath(CFG.web_dir)
    rel = path.lstrip("/") or "index.html"
    full = os.path.realpath(os.path.join(root, rel))
    if not full.startswith(root + os.sep):
        return None
    if os.path.isfile(full):
        return full
    if "." not in os.path.basename(rel):  # маршрут SPA
        idx = os.path.join(root, "index.html")
        return idx if os.path.isfile(idx) else None
    return None


ROUTES = [
    # (метод, шаблон, обработчик, нужна_авторизация)
    ("GET", r"/v1/health", lambda c: {"ok": True, "clinics": list(CFG.clients)}, False),
    ("POST", r"/v1/auth/login", r_login, False),
    ("POST", r"/v1/auth/request-password", r_request_password, False),
    ("POST", r"/v1/auth/register", r_register, False),
    ("POST", r"/v1/auth/otp/request", r_otp_request, False),
    ("POST", r"/v1/auth/otp/verify", r_otp_verify, False),
    ("POST", r"/v1/auth/refresh", r_refresh, False),
    ("POST", r"/v1/auth/logout", r_logout, True),
    ("GET", r"/v1/me", r_me, True),
    ("POST", r"/v1/push/register", r_push_register, True),
    ("GET", r"/v1/notifications", r_notifications, True),
    ("POST", r"/v1/notifications/read", r_notifications_read, True),
    ("GET", r"/v1/clinics", r_clinics, True),
    ("GET", r"/v1/public/clinics", r_public_clinics, False),
    ("GET", r"/v1/public/config", r_public_config, False),
    ("POST", r"/v1/demo/start", r_demo_start, False),
    ("GET", r"/v1/demo/inbox", r_demo_inbox, True),
    ("GET", r"/v1/patient/clinics", r_p_clinics, True),
    ("GET", r"/v1/patient/profile", r_p_profile, True),
    ("GET", r"/v1/patient/booking/services", r_p_booking_services, True),
    ("GET", r"/v1/patient/doctors", r_p_doctors, True),
    ("POST", r"/v1/patient/ai/triage", r_p_ai_triage, True),
    ("GET", r"/v1/doctor/appointments/(?P<id>\d+)/ai-brief", r_d_ai_brief, True),
    ("GET", r"/v1/patient/booking/staff", r_p_booking_staff, True),
    ("GET", r"/v1/patient/booking/slots", r_p_booking_slots, True),
    ("POST", r"/v1/patient/appointments", r_p_appointment_create, True),
    ("GET", r"/v1/patient/appointments", r_p_appointments, True),
    ("GET", r"/v1/patient/appointments/(?P<id>\d+)", r_p_appointment, True),
    ("DELETE", r"/v1/patient/appointments/(?P<id>\d+)", r_p_appointment_cancel, True),
    ("PATCH", r"/v1/patient/appointments/(?P<id>\d+)", r_p_appointment_move, True),
    ("GET", r"/v1/patient/appointments/(?P<id>\d+)/questionnaire", r_p_questionnaire_get, True),
    ("PUT", r"/v1/patient/appointments/(?P<id>\d+)/questionnaire", r_p_questionnaire_put, True),
    ("POST", r"/v1/patient/appointments/(?P<id>\d+)/pay", r_p_pay, True),
    ("GET", r"/v1/patient/records", r_p_records, True),
    ("GET", r"/v1/patient/protocols/(?P<id>\d+)", r_p_protocol, True),
    ("GET", r"/v1/patient/documents", r_p_documents, True),
    ("GET", r"/v1/patient/payments", r_p_payments, True),
    ("GET", r"/v1/patient/bonuses", r_p_bonuses, True),
    ("GET", r"/v1/doctor/clinics", r_d_clinics, True),
    ("GET", r"/v1/doctor/schedule", r_d_schedule, True),
    ("GET", r"/v1/doctor/patients/(?P<pid>\d+)", r_d_patient, True),
    ("GET", r"/v1/doctor/patients/(?P<pid>\d+)/history", r_d_patient_history, True),
    ("GET", r"/v1/doctor/templates", r_d_templates, True),
    ("GET", r"/v1/doctor/appointments/(?P<id>\d+)/protocol", r_d_protocol_get, True),
    ("PUT", r"/v1/doctor/appointments/(?P<id>\d+)/protocol", r_d_protocol_put, True),
    ("POST", r"/v1/doctor/appointments/(?P<id>\d+)/state", r_d_visit_state, True),
    ("POST", r"/v1/doctor/appointments/(?P<id>\d+)/files", r_d_upload, True),
    ("GET", r"/v1/files/(?P<id>f_[0-9a-z_]+)", r_file, True),
    ("POST", r"/v1/files/(?P<id>f_[0-9a-z_]+)/link", r_file_link, True),
    ("GET", r"/v1/assets/(?P<cid>[a-z0-9]+)/(?P<did>\d+)/(?P<kind>[a-z]+)", r_asset, True),
]
COMPILED = [(m, re.compile("^" + p + "$"), fn, auth) for m, p, fn, auth in ROUTES]


class Handler(BaseHTTPRequestHandler):
    server_version = "gateway"   # без версии и названия стека
    sys_version = ""
    timeout = REQ_TIMEOUT

    def log_message(self, fmt, *args):
        if os.environ.get("GATEWAY_QUIET") != "1":
            # в лог не пишем query-строки и тела — там могут быть персональные данные
            sys.stderr.write(f"{self.address_string()} {self.command} {urlparse(self.path).path} {args[1] if len(args) > 1 else ''}\n")

    def _security_headers(self, csp, cache="no-store"):
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", csp)
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if CFG.public_url.startswith("https://"):
            self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")

    def _headers(self, status, ctype, length):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self._security_headers(HTML_CSP if ctype.startswith("text/html") else FILE_CSP)
        origin = self.headers.get("Origin")
        if origin and origin in CFG.cors:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.end_headers()

    def _expo_manifest(self):
        # без заголовка платформы Expo CLI считает запрос iOS — делаем так же
        plat = (self.headers.get("expo-platform") or "ios").lower()
        if plat not in ("ios", "android") or not expo_ready():
            raise HttpError(404, "not_found", "Пакет для Expo Go не найден")
        manifest = json.dumps(expo_manifest(plat), ensure_ascii=False).encode()
        accept = (self.headers.get("Accept") or "").lower()
        if "multipart/mixed" in accept:  # Expo Go просит multipart первым — отвечаем, как сервер разработки
            boundary = "formdata-" + secrets.token_hex(8)
            raw = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"manifest\"\r\n"
                   f"Content-Type: application/json\r\n\r\n").encode() + manifest + f"\r\n--{boundary}--\r\n".encode()
            ctype = f"multipart/mixed; boundary={boundary}"
        elif "expo+json" in accept:
            raw, ctype = manifest, "application/expo+json"
        else:
            raw, ctype = manifest, "application/json"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("expo-protocol-version", "0")
        self.send_header("expo-sfv-version", "0")
        self.send_header("Cache-Control", "private, max-age=0")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(raw)

    def client_ip(self):
        if CFG.trust_proxy:
            fwd = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
            if re.fullmatch(r"[0-9a-fA-F:.]{3,45}", fwd):
                return fwd
        return self.client_address[0]

    def _static(self, full):
        with open(full, "rb") as f:
            raw = f.read()
        hashed = "/_expo/static/" in full.replace(os.sep, "/") or "/assets/" in full.replace(os.sep, "/")
        self.send_response(200)
        self.send_header("Content-Type", WEB_TYPES.get(os.path.splitext(full)[1].lower(), "application/octet-stream"))
        self.send_header("Content-Length", str(len(raw)))
        # файлы с хэшем в имени не меняются — пусть кэшируются; index.html — всегда свежий
        self._security_headers(web_csp(), "public, max-age=31536000, immutable" if hashed else "no-cache")
        self.end_headers()
        self.wfile.write(raw)

    def _json(self, status, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode()
        self._headers(status, "application/json; charset=utf-8", len(raw))
        self.wfile.write(raw)

    def _html(self, status, text):
        raw = text.encode()
        self._headers(status, "text/html; charset=utf-8", len(raw))
        self.wfile.write(raw)

    def do_OPTIONS(self):
        origin = self.headers.get("Origin")
        self.send_response(204)
        if origin and origin in CFG.cors:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE")
            self.send_header("Access-Control-Allow-Headers", "Authorization,Content-Type,X-Clinic-Id,Idempotency-Key")
            self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def _dispatch(self, method):
        u = urlparse(self.path)
        path = u.path.rstrip("/") or "/"
        query = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if not LIMITER.allow(self.client_ip()):
                raise HttpError(429, "rate_limited", "Слишком много запросов. Подождите минуту")
            # ---- HTML-страницы ----
            if path == "/admin" and method == "GET":
                # за прокси адрес из заголовка можно подделать, поэтому там — только явное разрешение
                local = not CFG.trust_proxy and self.client_address[0] in ("127.0.0.1", "::1")
                if not (CFG.admin_remote or local):
                    raise HttpError(403, "forbidden", "Админка доступна только с этого компьютера")
                if not secrets.compare_digest(query.get("key", ""), CFG.admin_key):
                    raise HttpError(403, "forbidden", "Неверный ключ")
                return self._html(200, page_admin(None))
            m = re.fullmatch(r"/pay/([A-Za-z0-9_\-]+)(/confirm)?", path)
            if m and method in ("GET", "POST"):
                st, text = page_pay(m.group(1), confirm=(method == "POST" and bool(m.group(2))))
                return self._html(st, text)
            m = re.fullmatch(r"/dl/([A-Za-z0-9_\-]+)", path)
            if m and method == "GET":
                f = page_download(m.group(1))
                if not f:
                    return self._html(410, "<h3>Ссылка устарела. Откройте документ в приложении ещё раз.</h3>")
                if f["blob"] is None:
                    rows = json.loads(f["content"] or "[]")
                    body = "".join(f"<tr><td>{html.escape(str(r.get('name')))}</td><td><b>{html.escape(str(r.get('value')))}</b> "
                                   f"{html.escape(str(r.get('unit')))}</td><td>{html.escape(str(r.get('ref')))}</td></tr>" for r in rows)
                    return self._html(200, f"<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
                                           f"<h3>{html.escape(f['title'])}</h3><table border=1 cellpadding=6>{body}</table>")
                ext = {"image/png": "png", "image/jpeg": "jpg", "video/mp4": "mp4", "application/pdf": "pdf"}.get(f["mime"], "bin")
                self.send_response(200)
                self.send_header("Content-Type", f["mime"])
                self.send_header("Content-Length", str(len(f["blob"])))
                self.send_header("Content-Disposition", f'inline; filename="{f["id"]}.{ext}"')
                self._security_headers(FILE_CSP)
                self.end_headers()
                self.wfile.write(f["blob"])
                return
            if path == "/jury" and method == "GET" and CFG.web_dir:
                # по ссылке для жюри — сразу в приложение; описание проекта осталось на /about
                self.send_response(302)
                self.send_header("Location", "/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if path in ("/install", "/android", "/ios") and method == "GET":
                return self._html(200, install_page())
            if path == "/qr-ios.png" and method == "GET":
                return self._static(os.path.join(HERE, "qr-ios.png"))
            if path == "/download/mydoc.apk" and method == "GET":
                f = apk_file()
                if not f:
                    raise HttpError(404, "not_found", "APK ещё не собран")
                with open(f, "rb") as fh:
                    raw = fh.read()
                self.send_response(200)
                self.send_header("Content-Type", "application/vnd.android.package-archive")
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Content-Disposition", 'attachment; filename="MyDoc.apk"')
                self._security_headers(FILE_CSP, "public, max-age=600")
                self.end_headers()
                self.wfile.write(raw)
                return
            if path == "/expo" and method == "GET":
                return self._expo_manifest()
            if path.startswith("/expo/") and method == "GET" and CFG.expo_dir:
                f = safe_join(CFG.expo_dir, path[len("/expo/"):])
                if not f or f.endswith(".json"):
                    raise HttpError(404, "not_found", "Нет такого файла")
                return self._static(f)
            if path in ("/about", "/jury") and method == "GET":
                return self._html(200, jury_page())
            if method == "GET" and not path.startswith("/v1/"):
                full = web_file(path)
                if not full and path.startswith("/assets/") and CFG.expo_dir:
                    full = safe_join(CFG.expo_dir, path)  # ресурсы пакета Expo Go (шрифты иконок)
                if full:
                    return self._static(full)
                if path == "/":
                    self.send_response(302)
                    self.send_header("Location", "/about")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
            # ---- JSON API ----
            raw_len = self.headers.get("Content-Length") or "0"
            if not raw_len.isdigit():
                raise HttpError(400, "bad_length", "Некорректная длина запроса")
            length = int(raw_len)
            if length > MAX_BODY:
                raise HttpError(413, "too_large", "Слишком большой запрос")
            body = {}
            if length:
                if "application/json" not in (self.headers.get("Content-Type") or ""):
                    raise HttpError(415, "json_only", "Ожидается application/json")
                body = json.loads(self.rfile.read(length).decode())
                if not isinstance(body, dict):
                    raise HttpError(400, "bad_json", "Ожидается JSON-объект")
            for m_, rx, fn, need_auth in COMPILED:
                mm = rx.match(path)
                if mm and m_ == method:
                    ctx = Ctx(self, method, path, query, body, mm.groupdict())
                    if need_auth:
                        authenticate(ctx)
                    res = fn(ctx)
                    if isinstance(res, tuple) and res[0] == "raw":
                        self._headers(200, res[1], len(res[2]))
                        self.wfile.write(res[2])
                        return
                    if isinstance(res, tuple) and res[0] == "json":
                        return self._json(200, res[1])
                    return self._json(200, res)
            raise HttpError(404, "not_found", "Нет такого метода")
        except HttpError as e:
            self._json(e.status, {"error": {"code": e.code, "message": e.message}})
        except (json.JSONDecodeError, KeyError, ValueError, TypeError) as e:
            # место ошибки — в лог (файл:строка и текст исключения), чтобы разобрать формат данных МИС
            tb = traceback.extract_tb(e.__traceback__)[-3:]
            print(f"[400] {self.command} {urlparse(self.path).path}: {type(e).__name__}: {str(e)[:160]} @ "
                  + " <- ".join(f"{os.path.basename(f.filename)}:{f.lineno}" for f in reversed(tb)))
            self._json(400, {"error": {"code": "bad_request", "message": f"Некорректный запрос ({type(e).__name__})"}})
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            self._json(500, {"error": {"code": "internal", "message": "Внутренняя ошибка шлюза"}})

    def do_GET(self):
        self._dispatch("GET")

    def do_HEAD(self):
        # проверки доступности (балансировщики, мониторинг) часто шлют HEAD
        if urlparse(self.path).path.rstrip("/") == "/v1/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", "0")
            self.end_headers()
        else:
            self._dispatch("GET")

    def do_POST(self):
        self._dispatch("POST")

    def do_PUT(self):
        self._dispatch("PUT")

    def do_PATCH(self):
        self._dispatch("PATCH")

    def do_DELETE(self):
        self._dispatch("DELETE")


# ======================= запуск и демо-данные =======================

def init():
    global CFG, DB
    CFG = Config()
    DB = Store(CFG.db_path)


def phone_or_none(v):
    try:
        return norm_phone(v) if v else None
    except HttpError:
        return None


def seed_accounts():
    """Учётки для входа в реальную МИС из переменной SEED_ACCOUNTS (пароли не хранятся в коде).

    Формат: «телефон:пароль» через «;». Пациента находим по телефону в каждой клинике.
    Врача — по логину сотрудника в МИС (совпадает с телефоном) или явно: «телефон:пароль:doctor:id».
    """
    raw = os.environ.get("SEED_ACCOUNTS", "").strip()
    for item in [x.strip() for x in raw.split(";") if x.strip()]:
        parts = item.split(":")
        if len(parts) < 2:
            continue
        phone, pw = norm_phone(parts[0]), parts[1]
        acc = DB.ensure_account(phone)
        DB.set_password(acc["id"], pw)
        found = []
        want = parts[2] if len(parts) >= 3 else ""
        if want == "doctor" and len(parts) >= 4 and parts[3].strip().isdigit():
            for cid in CFG.clients:
                DB.link(acc["id"], cid, "doctor", int(parts[3]))
                found.append(f"{cid}:врач")
        else:
            for cid, pid in find_patient_everywhere(phone):
                DB.link(acc["id"], cid, "patient", pid)
                found.append(f"{cid}:пациент")
            for cid in CFG.clients:
                try:
                    staff = mis(client(cid).list_all, "users")
                except HttpError:
                    continue
                for u in staff:
                    if phone in (phone_or_none(u.get("username")), phone_or_none(u.get("phone")),
                                 phone_or_none(u.get("login")), phone_or_none(u.get("mobile"))):
                        DB.link(acc["id"], cid, "doctor", int(u["id"]))
                        found.append(f"{cid}:врач")
                if want == "doctor" and not any(f.startswith(cid + ":врач") for f in found):
                    # логин врача не совпал с телефоном: печатаем сотрудников, чтобы выбрать id (ФИО — не данные пациентов)
                    print(f"Сотрудники {cid}: " + "; ".join(f"{u['id']} {u.get('fullname', '')}" for u in staff[:200]))
        print(f"Учётка …{phone[-4:]}: {', '.join(found) or 'в МИС не найдена — укажите «телефон:пароль:doctor:id»'}")


def seed_demo():
    def acc(phone, pw, links):
        a = DB.ensure_account(phone)
        DB.set_password(a["id"], pw)
        for cid, role, mid in links:
            DB.link(a["id"], cid, role, mid)
    acc("77010000001", "patient123", [("c1", "patient", 101), ("c2", "patient", 102)])
    acc("77010000002", "patient123", [("c1", "patient", 102)])
    acc("77020000001", "doctor123", [("c1", "doctor", 11), ("c2", "doctor", 21)])
    acc("77020000002", "doctor123", [("c1", "doctor", 12), ("c2", "patient", 101)])
    acc("77020000003", "doctor123", [("c2", "doctor", 22)])
    for cid, did, seed in (("c1", 11, 1), ("c1", 12, 2), ("c2", 21, 3), ("c2", 22, 4)):
        DB.x("INSERT OR REPLACE INTO doctor_assets VALUES(?,?,?,?)", (cid, did, "signature", pngs.signature(seed)))
        DB.x("INSERT OR REPLACE INTO doctor_assets VALUES(?,?,?,?)", (cid, did, "stamp", pngs.stamp()))
    files = [
        ("f_us1", "c1", 101, 5002, "image", "УЗИ: печень", "image/png", pngs.ultrasound(1), None, "server"),
        ("f_us2", "c1", 101, 5002, "image", "УЗИ: желчный пузырь", "image/png", pngs.ultrasound(2), None, "email"),
        ("f_us3", "c1", 101, None, "image", "Снимок от врача (пришёл по почте)", "image/png", pngs.ultrasound(3), None, "email"),
        ("f_lab1", "c1", 101, 5002, "lab", "Общий анализ крови", "application/json", None, json.dumps([
            {"name": "Гемоглобин", "value": "128", "unit": "г/л", "ref": "120–140", "flag": ""},
            {"name": "Лейкоциты", "value": "10,4", "unit": "×10⁹/л", "ref": "4,0–9,0", "flag": "high"},
            {"name": "СОЭ", "value": "18", "unit": "мм/ч", "ref": "2–15", "flag": "high"}], ensure_ascii=False), "lab"),
    ]
    for f in files:
        DB.x("INSERT OR REPLACE INTO files(id, clinic_id, patient_id, journal_id, kind, title, mime, blob, content, source,"
             " published, created) VALUES(?,?,?,?,?,?,?,?,?,?,1,?)", (*f, time.time()))
    print("Демо-учётки созданы: пациенты 77010000001/77010000002 (patient123), "
          "врачи 77020000001/77020000002/77020000003 (doctor123)")


class Server(ThreadingHTTPServer):
    # На Windows SO_REUSEADDR позволяет молча занять уже занятый порт — запрещаем,
    # чтобы при конфликте была понятная ошибка, а не «пустой ответ».
    allow_reuse_address = os.name != "nt"
    daemon_threads = True


def serve(host, port):
    try:
        srv = Server((host, port), Handler)
    except OSError:
        sys.exit(f"\n[!] Порт {port} занят другой программой (или старым запуском сервера).\n"
                 f"    Закройте старые окна с сервером или запустите на другом порту: python start_demo.py --port 8088")
    print(f"Шлюз MyDoc: http://{host}:{port}  клиники: {', '.join(CFG.clients) or 'нет'}")
    print(f"Админка (эмуляция МИС): http://127.0.0.1:{port}/admin?key={CFG.admin_key}")
    srv.serve_forever()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["serve", "seed-demo", "create-doctor"])
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--phone")
    ap.add_argument("--clinic")
    ap.add_argument("--mis-user-id", type=int)
    ap.add_argument("--password")
    a = ap.parse_args()
    init()
    if a.cmd == "seed-demo":
        seed_demo()
    elif a.cmd == "create-doctor":
        if not (a.phone and a.clinic and a.mis_user_id and a.password):
            sys.exit("Нужны --phone --clinic --mis-user-id --password")
        acc_ = DB.ensure_account(norm_phone(a.phone))
        DB.set_password(acc_["id"], a.password)
        DB.link(acc_["id"], a.clinic, "doctor", a.mis_user_id)
        print("Врач добавлен")
    else:
        serve(a.host, a.port)

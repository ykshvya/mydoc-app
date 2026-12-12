#!/usr/bin/env python3
"""Эмулятор api.my-doc.kz для разработки и демо без сети."""
import argparse
import copy
import datetime as dt
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import seed_mydoc

TZ = dt.timezone(dt.timedelta(hours=5))
LOCK = threading.RLock()
SUBS: dict = {}
LAST_CALL: dict = {}
RATE_INTERVAL = float(os.environ.get("MOCK_RATE_INTERVAL", "2"))


def now_str() -> str:
    return dt.datetime.now(TZ).strftime("%Y-%m-%d %H:%M:%S")


def hms_to_sec(v: str) -> int:
    parts = [int(p) for p in v.split(":")]
    while len(parts) < 3:
        parts.append(0)
    return parts[0] * 3600 + parts[1] * 60 + parts[2]


def sec_to_hm(s: int) -> str:
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}"


def next_id(rows, start=1):
    return max([r["id"] for r in rows] + [start - 1]) + 1


class ApiError(Exception):
    def __init__(self, status, msg):
        super().__init__(msg)
        self.status, self.msg = status, msg


def ok(data, **extra):
    return 200, {"IsSuccess": True, "Data": data, **extra}


def paged(rows, q):
    page = max(int(q.get("page", 1)), 1)
    limit = min(max(int(q.get("limit", 50)), 1), 500)
    total = len(rows)
    chunk = rows[(page - 1) * limit: page * limit]
    return ok(chunk, TotalCount=total, TotalPages=(total + limit - 1) // limit)


def cursored(rows, q):
    rows = sorted(rows, key=lambda r: r["id"])
    cur = int(q.get("cursor", 0) or 0)
    limit = min(max(int(q.get("limit", 100)), 1), 500)
    rest = [r for r in rows if r["id"] > cur]
    chunk = rest[:limit]
    has_more = len(rest) > limit
    return ok(chunk, NextCursor=(chunk[-1]["id"] if has_more else None), HasMore=has_more)


def filt(rows, q, keys):
    for k in keys:
        if k in q and q[k] != "":
            vals = set(str(q[k]).split(","))
            rows = [r for r in rows if str(r.get(k)) in vals]
    return rows


def check_branch(sub, branch_id, required=True):
    if branch_id in (None, ""):
        if required:
            raise ApiError(400, "branch_id обязателен")
        return None
    bid = int(branch_id)
    if bid not in [b["id"] for b in sub["branches"]]:
        raise ApiError(403, "branch_id не входит в allowedBranchIds токена")
    return bid


def busy_intervals(sub, master_id, day, exclude_id=None):
    out = []
    for r in sub["journal"]:
        if r["master_id"] == master_id and r["day"] == day and r["rec_status"] == 1 and r["id"] != exclude_id:
            out.append((hms_to_sec(r["timefrom"]), hms_to_sec(r["timeto"])))
    return out


def free_slots(sub, branch_id, staff_id, day, duration, exclude_id=None):
    wt = [w for w in sub["worktime"] if w["user_id"] == staff_id and w["branch_id"] == branch_id and w["day"] == day]
    busy = busy_intervals(sub, staff_id, day, exclude_id)
    now = dt.datetime.now(TZ)
    slots = []
    for w in wt:
        start = dt.datetime.fromtimestamp(w["time_from"], TZ)
        end = dt.datetime.fromtimestamp(w["time_to"], TZ)
        s = start.hour * 3600 + start.minute * 60
        e = end.hour * 3600 + end.minute * 60
        while s + duration <= e:
            slot_dt = dt.datetime.fromisoformat(day).replace(tzinfo=TZ) + dt.timedelta(seconds=s)
            overlap = any(s < b_to and s + duration > b_from for b_from, b_to in busy)
            if not overlap and slot_dt > now:
                slots.append({"from": s, "to": s + duration, "from_time": sec_to_hm(s), "to_time": sec_to_hm(s + duration)})
            s += duration
    return slots


def service(sub, sid):
    for s in sub["services"]:
        if s["id"] == sid:
            return s
    raise ApiError(422, f"Услуга {sid} не найдена")


def patient_out(p):
    return {k: p.get(k) for k in ("id", "branch_id", "fio", "dob", "sex", "phone", "iin", "resident", "passport",
                                  "address", "flat_num", "online_access", "send_notice", "reg_from", "createdate",
                                  "last_update_time")}


def journal_out(sub, r):
    details = []
    for sid in r["services"]:
        s = service(sub, sid)
        details.append({"service_id": sid, "cost": s["cost"], "serv_cost": s["cost"], "sal_value": 0,
                        "duration": s["duration"], "detail_status": 1})
    return {"id": r["id"], "patient_id": r["patient_id"], "day": r["day"], "timefrom": r["timefrom"],
            "timeto": r["timeto"], "master_id": r["master_id"], "status": r["status"], "rec_status": r["rec_status"],
            "comment": r.get("comment", ""), "token": f"tok{r['id']}", "branch_id": r["branch_id"],
            "reg_from": r.get("reg_from", 0), "last_update_time": r.get("last_update_time", now_str()),
            "details": details}


# ---------- обработчики ----------

def h_branches(sub, q, body, pid):
    if pid:
        b = [x for x in sub["branches"] if x["id"] == int(pid)]
        if not b:
            raise ApiError(404, "Филиал не найден")
        return ok(b[0])
    return paged(filt(sub["branches"], q, ["id", "name", "short_name", "director", "bin"]), q)


def h_patients_get(sub, q, body, pid):
    rows = [patient_out(p) for p in sub["patients"]]
    rows = filt(rows, q, ["id", "branch_id", "phone", "iin"])
    if q.get("fio"):
        needle = q["fio"].lower()
        rows = [r for r in rows if needle in r["fio"].lower()]
    if q.get("last_update_time"):
        rows = [r for r in rows if r["last_update_time"] >= q["last_update_time"]]
    return cursored(rows, q)


def h_patients_post(sub, q, body, pid):
    for f in ("branch_id", "source", "country_id", "cl_name", "cl_dob", "cl_sex", "cl_phone", "cl_resident"):
        if body.get(f) in (None, ""):
            raise ApiError(400, f"Поле {f} обязательно")
    bid = check_branch(sub, body["branch_id"])
    iin = str(body.get("cl_iin") or "")
    if int(body["cl_resident"]) == 1 and len(iin) != 12:
        raise ApiError(422, "Для резидента нужен ИИН из 12 цифр")
    for p in sub["patients"]:
        if iin and p["iin"] == iin:
            return ok({"id": p["id"], "is_new": False})
    d, m, y = body["cl_dob"].split(".")
    p = {"id": next_id(sub["patients"], 101), "branch_id": bid, "fio": body["cl_name"], "dob": f"{y}-{m}-{d}",
         "sex": int(body["cl_sex"]), "phone": str(body["cl_phone"]), "iin": iin, "resident": int(body["cl_resident"]),
         "online_access": 1, "send_notice": 1, "reg_from": body["source"], "createdate": now_str(),
         "last_update_time": now_str()}
    sub["patients"].append(p)
    return ok({"id": p["id"], "is_new": True})


def h_users(sub, q, body, pid):
    rows = [{"id": u["id"], "fullname": u["fullname"], "username": u["username"]} for u in sub["users"]]
    rows = filt(rows, q, ["id", "username"])
    if q.get("branch_id"):
        bid = check_branch(sub, q["branch_id"])
        rows = [r for r in rows if bid in sub["staff_branches"].get(r["id"], [])]
    if q.get("fullname"):
        rows = [r for r in rows if q["fullname"].lower() in r["fullname"].lower()]
    return paged(rows, q)


def h_worktime(sub, q, body, pid):
    rows = [dict(w, id=i + 1) for i, w in enumerate(sub["worktime"])]
    if q.get("branch_id"):
        check_branch(sub, q["branch_id"])
    rows = filt(rows, q, ["branch_id", "user_id", "doc_id", "is_staff", "day"])
    return paged(rows, q)


def h_services(sub, q, body, pid):
    return paged(filt(sub["services"], q, ["id", "category_id"]), q)


def h_categories(sub, q, body, pid):
    return paged(sub["categories"], q)


def h_bookingservices(sub, q, body, pid):
    bid = check_branch(sub, q.get("branch_id"))
    staff = [u for u in sub["users"] if bid in sub["staff_branches"].get(u["id"], [])]
    if q.get("staff_id"):
        staff = [u for u in staff if u["id"] == int(q["staff_id"])]
    wanted = set(int(x) for x in q["service_ids"].split(",")) if q.get("service_ids") else None
    out = []
    for s in sub["services"]:
        if not s["online"] or (wanted and s["id"] not in wanted):
            continue
        masters = [u for u in staff if s["id"] in sub["staff_services"].get(u["id"], [])]
        if not masters:
            continue
        first, count = None, 0
        today = dt.datetime.now(TZ).date()
        for i in range(0, 21):
            d = (today + dt.timedelta(days=i)).isoformat()
            n = sum(len(free_slots(sub, bid, m["id"], d, s["duration"])) for m in masters)
            if n and first is None:
                first = d
            count += n
        if count:
            out.append({"id": s["id"], "name": s["name"], "category_id": s["category_id"], "cost": s["cost"],
                        "minCost": s["cost"], "maxCost": s["cost"], "duration": s["duration"],
                        "slots_count": count, "max_window": 21, "first_date": first})
    cats = [c for c in sub["categories"] if c["id"] in {s["category_id"] for s in out}]
    return ok({"categories": cats, "services": out})


def h_bookingstaff(sub, q, body, pid):
    bid = check_branch(sub, q.get("branch_id"))
    wanted = [int(x) for x in q["service_ids"].split(",")] if q.get("service_ids") else []
    out = []
    for i, u in enumerate(sub["users"]):
        if bid not in sub["staff_branches"].get(u["id"], []):
            continue
        svc = sub["staff_services"].get(u["id"], [])
        if wanted and not all(w in svc for w in wanted):
            continue
        dur = sum(service(sub, w)["duration"] for w in wanted) if wanted else 1800
        cost = sum(service(sub, w)["cost"] for w in wanted) if wanted else 0
        out.append({"id": u["id"], "fullname": u["fullname"], "position": u["position"], "photo": None,
                    "reviews_count": 0, "rating": 5.0, "duration": dur, "cost": cost, "sort": i})
    return ok(out)


def h_bookingavailability(sub, q, body, pid):
    bid = check_branch(sub, q.get("branch_id"))
    if not q.get("service_ids") or not q.get("staff_id"):
        raise ApiError(400, "service_ids и staff_id обязательны")
    sids = [int(x) for x in q["service_ids"].split(",")]
    staff_id = int(q["staff_id"])
    dur = sum(service(sub, s)["duration"] for s in sids)
    today = dt.datetime.now(TZ).date()
    avail = []
    for i in range(0, 21):
        d = (today + dt.timedelta(days=i)).isoformat()
        if free_slots(sub, bid, staff_id, d, dur):
            avail.append(d)
    day_q = q.get("datetime") or (avail[0] if avail else today.isoformat())
    slots = free_slots(sub, bid, staff_id, day_q, dur)
    date_ts = int(dt.datetime.fromisoformat(day_q).replace(tzinfo=TZ).timestamp())
    return ok({"date": day_q, "date_ts": date_ts, "master_id": staff_id, "min_duration": dur,
               "slots": slots, "available_dates": avail})


def h_appointments_post(sub, q, body, pid):
    for f in ("branch_id", "master_id", "service_ids", "day", "time_from", "country_id", "source"):
        if body.get(f) in (None, ""):
            raise ApiError(400, f"Поле {f} обязательно")
    bid = check_branch(sub, body["branch_id"])
    master = int(body["master_id"])
    sids = [int(x) for x in str(body["service_ids"]).split(",")] if not isinstance(body["service_ids"], list) else [int(x) for x in body["service_ids"]]
    for s in sids:
        if s not in sub["staff_services"].get(master, []):
            raise ApiError(422, "Услуга недоступна мастеру")
    dur = sum(service(sub, s)["duration"] for s in sids)
    start = hms_to_sec(body["time_from"])
    if not any(sl["from"] == start for sl in free_slots(sub, bid, master, body["day"], dur)):
        raise ApiError(409, "Время занято или нет свободного окна")
    is_new = False
    if body.get("cl_id"):
        pat = next((p for p in sub["patients"] if p["id"] == int(body["cl_id"])), None)
        if not pat:
            raise ApiError(404, "Пациент не найден")
        if not pat.get("online_access"):
            raise ApiError(403, "У пациента нет онлайн-доступа")
    else:
        code, res = h_patients_post(sub, q, {**body, "branch_id": bid}, None)
        pat = next(p for p in sub["patients"] if p["id"] == res["Data"]["id"])
        is_new = res["Data"]["is_new"]
    rec = {"id": next_id(sub["journal"], 5001), "patient_id": pat["id"], "branch_id": bid, "master_id": master,
           "day": body["day"], "timefrom": sec_to_hm(start) + ":00", "timeto": sec_to_hm(start + dur) + ":00",
           "status": 1, "rec_status": 1, "comment": "Api", "rec_type": 5, "reg_from": body["source"],
           "services": sids, "last_update_time": now_str()}
    sub["journal"].append(rec)
    total = sum(service(sub, s)["cost"] for s in sids)
    return ok({"id": rec["id"], "token": f"tok{rec['id']}", "day": rec["day"], "time_from": sec_to_hm(start),
               "time_to": sec_to_hm(start + dur), "master_id": master, "patient_id": pat["id"],
               "is_new_patient": is_new, "total_cost": total, "duration": dur})


def _record(sub, pid):
    rec = next((r for r in sub["journal"] if r["id"] == int(pid)), None)
    if not rec:
        raise ApiError(404, "Запись не найдена")
    return rec


def h_appointments_patch(sub, q, body, pid):
    rec = _record(sub, pid)
    if rec["rec_status"] == 0:
        raise ApiError(409, "Запись отменена")
    old = {"day": rec["day"], "time_from": rec["timefrom"][:5], "master_id": rec["master_id"], "service_ids": rec["services"]}
    master = int(body.get("master_id", rec["master_id"]))
    sids = [int(x) for x in body.get("service_ids", rec["services"])]
    dur = sum(service(sub, s)["duration"] for s in sids)
    day_ = body.get("day", rec["day"])
    start = hms_to_sec(body.get("time_from", rec["timefrom"]))
    if not any(sl["from"] == start for sl in free_slots(sub, rec["branch_id"], master, day_, dur, exclude_id=rec["id"])):
        raise ApiError(409, "Время занято или нет свободного окна")
    rec.update({"day": day_, "timefrom": sec_to_hm(start) + ":00", "timeto": sec_to_hm(start + dur) + ":00",
                "master_id": master, "services": sids, "last_update_time": now_str()})
    return ok({"id": rec["id"], "day": day_, "time_from": sec_to_hm(start), "master_id": master, "service_ids": sids,
               "duration": dur, "total_cost": sum(service(sub, s)["cost"] for s in sids),
               "updated_at": now_str(), "old": old})


def h_appointments_delete(sub, q, body, pid):
    rec = _record(sub, pid)
    if rec["rec_status"] == 1:
        rec.update({"rec_status": 0, "calling_res": int(q.get("calling_res", 0) or 0),
                    "cancel_comment": q.get("comment", "")[:255], "cancelled_at": now_str(),
                    "last_update_time": now_str()})
    return ok({"id": rec["id"], "status": 0, "calling_res": rec.get("calling_res"),
               "comment": rec.get("cancel_comment"), "cancelled_at": rec.get("cancelled_at")})


def h_journal(sub, q, body, pid):
    if q.get("branch_id"):
        check_branch(sub, q["branch_id"])
    rows = [journal_out(sub, r) for r in sub["journal"]]
    rows = filt(rows, q, ["id", "patient_id", "branch_id", "master_id", "status", "rec_status", "day"])
    return cursored(rows, q)


def h_patient_seeing(sub, q, body, pid):
    rows = filt(copy.deepcopy(sub["patient_seeing"]), q, ["id", "patient_id", "user_id", "branch_id", "status"])
    return cursored(rows, q)


def h_payments_post(sub, q, body, pid):
    for f in ("number", "branch_id", "cl_id", "record_id", "cash_id", "master_id", "isProduct", "money", "reservdate"):
        if body.get(f) in (None, ""):
            raise ApiError(400, f"Поле {f} обязательно")
    bid = check_branch(sub, body["branch_id"])
    if int(body["money"]) <= 0:
        raise ApiError(422, "money должно быть больше 0")
    for p in sub["payments"]:
        if p["number"] == str(body["number"]):
            return ok({"payment_ids": [p["id"]]})
    rec = _record(sub, body["record_id"])
    pay = {"id": next_id(sub["payments"], 9001), "number": str(body["number"]), "branch_id": bid,
           "cl_id": int(body["cl_id"]), "record_id": rec["id"], "money": int(body["money"]), "status": 1,
           "cbitem_type": "income", "date": now_str(), "cash_id": int(body["cash_id"]), "master_id": int(body["master_id"])}
    sub["payments"].append(pay)
    if rec["status"] in (1, 4):
        rec["status"] = 5
    return ok({"payment_ids": [pay["id"]]})


def h_journalpayments(sub, q, body, pid):
    rows = filt(sub["payments"], q, ["branch_id", "record_id", "cash_id", "master_id"])
    if q.get("client_id"):
        rows = [r for r in rows if str(r["cl_id"]) == str(q["client_id"])]
    return cursored(rows, q)


def h_cashboxes(sub, q, body, pid):
    return paged(filt(sub["cashboxes"], q, ["branch_id"]), q)


ROUTES = {
    ("GET", "branches"): h_branches,
    ("GET", "patients"): h_patients_get,
    ("POST", "patients"): h_patients_post,
    ("GET", "users"): h_users,
    ("GET", "worktime"): h_worktime,
    ("GET", "services"): h_services,
    ("GET", "servicecategories"): h_categories,
    ("GET", "bookingservices"): h_bookingservices,
    ("GET", "bookingstaff"): h_bookingstaff,
    ("GET", "bookingavailability"): h_bookingavailability,
    ("POST", "appointments"): h_appointments_post,
    ("PATCH", "appointments"): h_appointments_patch,
    ("DELETE", "appointments"): h_appointments_delete,
    ("GET", "journal"): h_journal,
    ("GET", "patient-seeing"): h_patient_seeing,
    ("POST", "payments"): h_payments_post,
    ("GET", "journalpayments"): h_journalpayments,
    ("GET", "cashboxes"): h_cashboxes,
}


class Handler(BaseHTTPRequestHandler):
    server_version = "MockMyDoc/1.0"

    def log_message(self, fmt, *args):
        if os.environ.get("MOCK_QUIET") != "1":
            super().log_message(fmt, *args)

    def _send(self, status, payload):
        raw = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _handle(self, method):
        try:
            u = urlparse(self.path)
            parts = [p for p in u.path.split("/") if p]
            if len(parts) < 2 or parts[0] != "api":
                raise ApiError(404, "Не найдено")
            if parts[1] == "payments" and len(parts) == 3 and parts[2] == "cancel" and method == "POST":
                resource, pid = "payments_cancel", None
            else:
                resource, pid = parts[1], (parts[2] if len(parts) > 2 else None)
            token = (self.headers.get("Authorization") or "").strip()
            with LOCK:
                sub = SUBS.get(token)
                if not sub:
                    raise ApiError(401, "Неверный токен")
                now = time.monotonic()
                if RATE_INTERVAL and now - LAST_CALL.get(token, 0) < RATE_INTERVAL:
                    raise ApiError(429, "Превышен лимит: не более одного запроса в 2 секунды")
                LAST_CALL[token] = now
                q = {k: v[0] for k, v in parse_qs(u.query).items()}
                length = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(length) or b"{}") if length else {}
                if resource == "payments_cancel":
                    pay = next((p for p in sub["payments"] if p["id"] == int(body.get("payment_id", 0))), None)
                    if not pay:
                        raise ApiError(404, "Платёж не найден")
                    pay["status"] = 0
                    status, payload = ok({"payment_id": pay["id"], "status": 0})
                else:
                    fn = ROUTES.get((method, resource))
                    if not fn:
                        raise ApiError(405, "Метод не поддерживается")
                    status, payload = fn(sub, q, body, pid)
            self._send(status, payload)
        except ApiError as e:
            self._send(e.status, {"IsSuccess": False, "Error": e.msg})
        except (ValueError, KeyError, json.JSONDecodeError) as e:
            self._send(400, {"IsSuccess": False, "Error": f"Некорректный запрос: {e}"})
        except Exception as e:  # noqa: BLE001
            self._send(500, {"IsSuccess": False, "Error": f"Внутренняя ошибка: {e}"})

    def do_GET(self):
        self._handle("GET")

    def do_POST(self):
        self._handle("POST")

    def do_PATCH(self):
        self._handle("PATCH")

    def do_DELETE(self):
        self._handle("DELETE")


def snapshot(token: str) -> dict:
    with LOCK:
        return copy.deepcopy(SUBS.get(token, {}))


class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"
    daemon_threads = True


def make_server(host="127.0.0.1", port=8090):
    SUBS.clear()
    SUBS.update(seed_mydoc.build())
    LAST_CALL.clear()
    try:
        return Server((host, port), Handler)
    except OSError:
        raise SystemExit(f"\n[!] Порт {port} (эмулятор MyDoc) занят — закройте старые окна с сервером")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8090)
    a = ap.parse_args()
    srv = make_server(a.host, a.port)
    print(f"Эмулятор MyDoc API: http://{a.host}:{a.port}/api/  токены: {', '.join(SUBS)}  лимит: {RATE_INTERVAL} c")
    srv.serve_forever()

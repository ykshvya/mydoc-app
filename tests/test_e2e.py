"""Сквозные тесты: эмулятор MyDoc + шлюз. Запуск: python -m unittest tests/test_e2e.py -v

Проверяет обязательные сценарии ТЗ (п. 11) и изоляцию клиник/ролей (п. 3.3, 10).
"""
import json
import os
import re
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "mock_mydoc"))
sys.path.insert(0, os.path.join(ROOT, "gateway"))

os.environ["MOCK_RATE_INTERVAL"] = "0"
os.environ["MOCK_QUIET"] = "1"
os.environ["GATEWAY_QUIET"] = "1"
os.environ["MYDOC_MIN_INTERVAL"] = "0"
os.environ["MYDOC_TOKEN_C1"] = "mock-north-token"
os.environ["MYDOC_TOKEN_C2"] = "mock-south-token"
os.environ["ADMIN_KEY"] = "test-admin"
os.environ["DEMO_MODE"] = "1"
WEB = tempfile.mkdtemp()
os.environ["WEB_DIR"] = WEB
with open(os.path.join(WEB, "index.html"), "w") as _f:
    _f.write("<!doctype html><script>window.x=1</script><div id=root></div>")
EXPO = tempfile.mkdtemp()
os.environ["EXPO_DIR"] = EXPO
os.makedirs(os.path.join(EXPO, "_expo", "static", "js", "ios"))
os.makedirs(os.path.join(EXPO, "assets"))
with open(os.path.join(EXPO, "_expo", "static", "js", "ios", "index-abc.js"), "w") as _f:
    _f.write("console.log('mydoc')")
with open(os.path.join(EXPO, "assets", "f00d"), "wb") as _f:
    _f.write(b"font-bytes")
with open(os.path.join(EXPO, "metadata.json"), "w") as _f:
    json.dump({"version": 0, "bundler": "metro", "fileMetadata": {"ios": {
        "bundle": "_expo/static/js/ios/index-abc.js", "assets": [{"path": "assets/f00d", "ext": "ttf"}]}}}, _f)
with open(os.path.join(EXPO, "expoConfig.json"), "w") as _f:
    json.dump({"name": "MyDoc", "slug": "mydoc-mobile", "sdkVersion": "58.0.0"}, _f)
DOWN = tempfile.mkdtemp()
os.environ["DOWNLOADS_DIR"] = DOWN
with open(os.path.join(DOWN, "mydoc.apk"), "wb") as _f:
    _f.write(b"PK-fake-apk")
with open(os.path.join(tempfile.gettempdir(), "secret.txt"), "w") as _f:
    _f.write("top secret")
os.environ["GATEWAY_DB"] = os.path.join(tempfile.mkdtemp(), "t.sqlite3")

import mock_mydoc  # noqa: E402

MOCK = mock_mydoc.make_server("127.0.0.1", 0)
os.environ["MYDOC_BASE_URL"] = f"http://127.0.0.1:{MOCK.server_address[1]}/api"
threading.Thread(target=MOCK.serve_forever, daemon=True).start()

import gateway  # noqa: E402

gateway.init()
gateway.seed_demo()
from http.server import ThreadingHTTPServer  # noqa: E402

GW = ThreadingHTTPServer(("127.0.0.1", 0), gateway.Handler)
BASE = f"http://127.0.0.1:{GW.server_address[1]}"
threading.Thread(target=GW.serve_forever, daemon=True).start()


def call(method, path, body=None, token=None, clinic=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    if clinic:
        req.add_header("X-Clinic-Id", clinic)
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read()
            ctype = r.headers.get("Content-Type", "")
            return r.status, (json.loads(raw) if "json" in ctype else raw)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def login(phone, pw):
    st, res = call("POST", "/v1/auth/login", {"phone": phone, "password": pw})
    assert st == 200, res
    return res["access_token"], res


class PatientFlow(unittest.TestCase):
    def test_login_and_clinics(self):
        tok, res = login("+7 701 000 00 01", "patient123")
        ids = {c["clinic_id"] for c in res["me"]["roles"]["patient"]}
        self.assertEqual(ids, {"c1", "c2"})

    def test_booking_end_to_end_reflects_in_mis(self):
        tok, _ = login("77010000002", "patient123")
        st, svc = call("GET", "/v1/patient/booking/services?branch_id=1", token=tok, clinic="c1")
        self.assertEqual(st, 200, svc)
        s = next(x for x in svc["items"] if "терапевт" in x["name"].lower())
        st, staff = call("GET", f"/v1/patient/booking/staff?branch_id=1&service_id={s['id']}", token=tok, clinic="c1")
        doc = staff["items"][0]
        st, first = call("GET", f"/v1/patient/booking/slots?branch_id=1&service_id={s['id']}&staff_id={doc['id']}",
                         token=tok, clinic="c1")
        st, slots = call("GET", f"/v1/patient/booking/slots?branch_id=1&service_id={s['id']}&staff_id={doc['id']}"
                                f"&date={first['available_dates'][2]}", token=tok, clinic="c1")
        self.assertTrue(slots["slots"], slots)
        body = {"branch_id": 1, "service_id": s["id"], "staff_id": doc["id"], "date": slots["date"],
                "time": slots["slots"][0]["time"]}
        key = str(uuid.uuid4())
        st, a1 = call("POST", "/v1/patient/appointments", body, tok, "c1", {"Idempotency-Key": key})
        self.assertEqual(st, 200, a1)
        # повтор с тем же ключом не создаёт вторую запись
        st, a2 = call("POST", "/v1/patient/appointments", body, tok, "c1", {"Idempotency-Key": key})
        self.assertEqual(a1["id"], a2["id"])
        # запись реально появилась в МИС
        rec = next(r for r in mock_mydoc.SUBS["mock-north-token"]["journal"] if r["id"] == a1["id"])
        self.assertEqual(rec["patient_id"], 102)
        self.assertEqual(rec["comment"], "Api")
        st, up = call("GET", "/v1/patient/appointments?scope=upcoming", token=tok, clinic="c1")
        self.assertIn(a1["id"], [a["id"] for a in up["items"]])
        # перенос и отмена
        st, sl2 = call("GET", f"/v1/patient/booking/slots?branch_id=1&service_id={s['id']}&staff_id={doc['id']}"
                              f"&date={slots['available_dates'][-1]}", token=tok, clinic="c1")
        st, moved = call("PATCH", f"/v1/patient/appointments/{a1['id']}",
                         {"date": sl2["date"], "time": sl2["slots"][0]["time"]}, tok, "c1")
        self.assertEqual(st, 200, moved)
        st, _ = call("DELETE", f"/v1/patient/appointments/{a1['id']}", token=tok, clinic="c1")
        self.assertEqual(st, 200)
        self.assertEqual(rec["rec_status"], 0)
        # врач получил уведомление
        dtok, _ = login("77020000001", "doctor123")
        st, n = call("GET", "/v1/notifications?role=doctor", token=dtok)
        self.assertTrue(any(x["title"] == "Новая запись" for x in n["items"]))

    def test_records_and_files(self):
        tok, _ = login("77010000001", "patient123")
        st, rec = call("GET", "/v1/patient/records", token=tok, clinic="c1")
        self.assertEqual(st, 200)
        self.assertTrue(any(r["kind"] == "visit" for r in rec["items"]))
        st, docs = call("GET", "/v1/patient/documents", token=tok, clinic="c1")
        self.assertEqual(len(docs["items"]), 4)
        st, blob = call("GET", "/v1/files/f_us1", token=tok)
        self.assertEqual(st, 200)
        self.assertTrue(blob.startswith(b"\x89PNG"))
        st, link = call("POST", "/v1/files/f_us1/link", token=tok)
        path = "/dl/" + link["url"].rsplit("/", 1)[1]
        self.assertTrue(urllib.request.urlopen(BASE + path).read().startswith(b"\x89PNG"))
        with self.assertRaises(urllib.error.HTTPError):  # ссылка одноразовая
            urllib.request.urlopen(BASE + path)
        st, past = call("GET", "/v1/patient/appointments?scope=past", token=tok, clinic="c1")
        self.assertGreaterEqual(len(past["items"]), 2)

    def test_payment_via_mis(self):
        tok, _ = login("77010000001", "patient123")
        st, pays = call("GET", "/v1/patient/payments", token=tok, clinic="c1")
        due = pays["due"][0]
        st, p = call("POST", f"/v1/patient/appointments/{due['appointment']['id']}/pay", token=tok, clinic="c1")
        token = p["pay_url"].rsplit("/", 1)[1]
        req = urllib.request.Request(f"{BASE}/pay/{token}/confirm", data=b"", method="POST")
        self.assertIn("Оплачено", urllib.request.urlopen(req).read().decode())
        mis_pays = mock_mydoc.SUBS["mock-north-token"]["payments"]
        self.assertTrue(any(x["number"] == f"app-{token}" for x in mis_pays))
        # повторное подтверждение не создаёт второй платёж
        urllib.request.urlopen(urllib.request.Request(f"{BASE}/pay/{token}/confirm", data=b"", method="POST"))
        self.assertEqual(sum(1 for x in mis_pays if x["number"] == f"app-{token}"), 1)

    def test_request_password_whatsapp(self):
        st, res = call("POST", "/v1/auth/request-password", {"phone": "87010000002"})
        self.assertEqual(st, 200)
        msg = gateway.DB.one("SELECT text FROM outbox WHERE phone='77010000002' ORDER BY id DESC")["text"]
        pw = re.search(r"входа в приложение: (\S+)\.", msg).group(1)
        login("77010000002", pw)
        gateway.DB.set_password(gateway.DB.account_by_phone("77010000002")["id"], "patient123")
        # неизвестный номер — такой же ответ (нельзя перебором узнать пациентов)
        st2, res2 = call("POST", "/v1/auth/request-password", {"phone": "77779999999"})
        self.assertEqual(res, res2)

    def test_register_no_duplicate_by_iin(self):
        before = len(mock_mydoc.SUBS["mock-north-token"]["patients"])
        st, res = call("POST", "/v1/auth/register", {
            "consent": True, "phone": "77011112233", "clinic_id": "c1", "branch_id": 1, "iin": "880515350456",
            "fio": "Петров Иван Сергеевич", "dob": "1988-05-15", "sex": 1})
        self.assertEqual(st, 200, res)
        self.assertEqual(len(mock_mydoc.SUBS["mock-north-token"]["patients"]), before)
        # пароль ушёл на номер из карты МИС, а не на введённый
        self.assertEqual(res["phone_hint"][-2:], "02")


class DoctorFlow(unittest.TestCase):
    def test_otp_login(self):
        st, _ = call("POST", "/v1/auth/otp/request", {"phone": "77020000003"})
        msg = gateway.DB.one("SELECT text FROM outbox WHERE phone='77020000003' ORDER BY id DESC")["text"]
        code = re.search(r"код для входа (\d{6})", msg).group(1)
        st, res = call("POST", "/v1/auth/otp/verify", {"phone": "77020000003", "code": "000000" if code != "000000" else "111111"})
        self.assertEqual(st, 401)
        st, res = call("POST", "/v1/auth/otp/verify", {"phone": "77020000003", "code": code})
        self.assertEqual(st, 200, res)
        # код одноразовый
        st, _ = call("POST", "/v1/auth/otp/verify", {"phone": "77020000003", "code": code})
        self.assertEqual(st, 401)

    def test_schedule_card_protocol_prefill_sign(self):
        ptok, _ = login("77010000001", "patient123")
        st, _ = call("PUT", "/v1/patient/appointments/5004/questionnaire",
                     {"values": {"complaints": "Головная боль", "medications": "Нет", "allergies": "Пенициллин"}}, ptok, "c1")
        self.assertEqual(st, 200, _)
        tok, _ = login("77020000001", "doctor123")
        day_ = next(r for r in mock_mydoc.SUBS["mock-north-token"]["journal"] if r["id"] == 5004)["day"]
        st, sch = call("GET", f"/v1/doctor/schedule?date={day_}", token=tok, clinic="c1")
        self.assertEqual(st, 200, sch)
        self.assertIn(5004, [a["id"] for a in sch["items"]])
        st, card = call("GET", "/v1/doctor/patients/101", token=tok, clinic="c1")
        self.assertEqual(card["fio"], "Сапарова Айгерим Болатовна")
        st, hist = call("GET", "/v1/doctor/patients/101/history", token=tok, clinic="c1")
        self.assertTrue(hist["mis_records"])
        st, pr = call("GET", "/v1/doctor/appointments/5004/protocol", token=tok, clinic="c1")
        self.assertEqual(pr["values"]["complaints"], "Головная боль")
        self.assertIn("allergies", pr["prefilled"])
        vals = dict(pr["values"], condition="удовлетворительное")
        st, saved = call("PUT", "/v1/doctor/appointments/5004/protocol",
                         {"template_id": pr["template_id"], "values": vals, "version": 0, "action": "save"}, tok, "c1")
        self.assertEqual(st, 200, saved)
        # подпись без обязательного «Диагноз» — отказ
        st, err = call("PUT", "/v1/doctor/appointments/5004/protocol",
                       {"template_id": pr["template_id"], "values": vals, "version": saved["version"], "action": "sign"}, tok, "c1")
        self.assertEqual(st, 422)
        self.assertIn("diagnosis", err["error"]["message"])
        vals["diagnosis"] = "Головная боль напряжения"
        vals["icd10"] = "G44.2"
        vals["prescriptions"] = [{"drug": "Ибупрофен", "dose": "200 мг", "frequency": "при боли", "days": 3}]
        # конфликт версий (протокол изменили на другом устройстве)
        st, _ = call("PUT", "/v1/doctor/appointments/5004/protocol",
                     {"template_id": pr["template_id"], "values": vals, "version": 0, "action": "sign"}, tok, "c1")
        self.assertEqual(st, 409)
        st, signed = call("PUT", "/v1/doctor/appointments/5004/protocol",
                          {"template_id": pr["template_id"], "values": vals, "version": saved["version"], "action": "sign"}, tok, "c1")
        self.assertEqual(signed["status"], "signed")
        # пациент видит подписанный протокол и уведомление
        st, p = call("GET", f"/v1/patient/protocols/{signed['id']}", token=ptok, clinic="c1")
        self.assertEqual(p["values"]["diagnosis"], "Головная боль напряжения")
        st, n = call("GET", "/v1/notifications?role=patient", token=ptok)
        self.assertTrue(any(x["title"] == "Заключение готово" for x in n["items"]))
        # админка (эмуляция десктопа) показывает подписанный протокол
        html = urllib.request.urlopen(f"{BASE}/admin?key=test-admin").read().decode()
        self.assertIn("подписан", html)


class Isolation(unittest.TestCase):
    """Права проверяются на сервере, а не скрытием кнопок (п. 3.3 ТЗ)."""

    def test_no_token(self):
        st, _ = call("GET", "/v1/patient/appointments", clinic="c1")
        self.assertEqual(st, 401)

    def test_patient_cannot_use_doctor_api(self):
        tok, _ = login("77010000001", "patient123")
        st, _ = call("GET", "/v1/doctor/schedule", token=tok, clinic="c1")
        self.assertEqual(st, 403)

    def test_doctor_cannot_open_other_clinic(self):
        tok, _ = login("77020000003", "doctor123")  # Касымов работает только в «Юге»
        st, _ = call("GET", "/v1/doctor/schedule", token=tok, clinic="c1")
        self.assertEqual(st, 403)

    def test_doctor_sees_only_own_patients(self):
        tok, _ = login("77020000002", "doctor123")  # Смирнова, к ней Петров (102) не записан
        st, _ = call("GET", "/v1/doctor/patients/102", token=tok, clinic="c1")
        self.assertEqual(st, 404)

    def test_same_id_different_clinics_not_mixed(self):
        # пациент 101 в «Севере» — Сапарова, в «Юге» — Смирнова. Ахметов работает в обеих.
        tok, _ = login("77020000001", "doctor123")
        st, a = call("GET", "/v1/doctor/patients/101", token=tok, clinic="c1")
        st, b = call("GET", "/v1/doctor/patients/101", token=tok, clinic="c2")
        self.assertNotEqual(a["fio"], b["fio"])
        st, files_b = call("GET", "/v1/doctor/patients/101/history", token=tok, clinic="c2")
        self.assertEqual(files_b["files"], [])  # снимки Сапаровой из «Севера» не утекли

    def test_patient_cannot_touch_foreign_appointment(self):
        tok, _ = login("77010000001", "patient123")
        st, _ = call("DELETE", "/v1/patient/appointments/5003", token=tok, clinic="c1")  # запись Петрова
        self.assertEqual(st, 404)
        st, _ = call("GET", "/v1/patient/appointments/5003", token=tok, clinic="c1")
        self.assertEqual(st, 404)

    def test_patient_cannot_download_foreign_file(self):
        tok, _ = login("77010000002", "patient123")
        st, _ = call("GET", "/v1/files/f_us1", token=tok)
        self.assertEqual(st, 404)

    def test_payments_per_clinic(self):
        tok, _ = login("77010000001", "patient123")
        st, a = call("GET", "/v1/patient/payments", token=tok, clinic="c1")
        st, b = call("GET", "/v1/patient/payments", token=tok, clinic="c2")
        self.assertTrue(all(h["amount"] != 3500 for h in a["history"]))
        self.assertTrue(any(h["amount"] == 3500 for h in b["history"]))

    def test_bruteforce_lockout(self):
        for _ in range(5):
            call("POST", "/v1/auth/login", {"phone": "77020000003", "password": "wrong"})
        st, res = call("POST", "/v1/auth/login", {"phone": "77020000003", "password": "doctor123"})
        self.assertEqual(st, 429)
        gateway.DB.clear_hits("login:77020000003")

    def test_refresh_rotation_and_reuse_detection(self):
        _, res = login("77010000002", "patient123")
        st, r2 = call("POST", "/v1/auth/refresh", {"refresh_token": res["refresh_token"]})
        self.assertEqual(st, 200)
        st, _ = call("POST", "/v1/auth/refresh", {"refresh_token": res["refresh_token"]})  # повтор старого
        self.assertEqual(st, 401)
        st, _ = call("GET", "/v1/me", token=r2["access_token"])  # вся цепочка отозвана
        self.assertEqual(st, 401)

    def test_mis_token_never_leaves_gateway(self):
        tok, _ = login("77010000001", "patient123")
        for path in ("/v1/me", "/v1/clinics", "/v1/patient/appointments?scope=past"):
            st, res = call("GET", path, token=tok, clinic="c1")
            self.assertNotIn("mock-north-token", json.dumps(res, ensure_ascii=False))


class Hardening(unittest.TestCase):
    """Защита от типовых атак: перечисление номеров, подмена файлов, флуд, кликджекинг."""

    def test_no_phone_enumeration(self):
        a = call("POST", "/v1/auth/login", {"phone": "77019998877", "password": "x"})
        b = call("POST", "/v1/auth/login", {"phone": "77010000002", "password": "wrong"})
        self.assertEqual(a, b)  # одинаковый ответ: есть номер в системе или нет — не узнать
        r1 = call("POST", "/v1/auth/request-password", {"phone": "77019998866"})
        r2 = call("POST", "/v1/auth/request-password", {"phone": "77020000003"})
        self.assertEqual(r1, r2)

    def test_password_request_cannot_lock_out_user(self):
        # злоумышленник знает номер и жмёт «получить пароль» — старый пароль продолжает работать
        for _ in range(2):
            call("POST", "/v1/auth/request-password", {"phone": "77020000002"})
        login("77020000002", "doctor123")

    def test_forged_token_rejected(self):
        st, _ = call("GET", "/v1/me", token="A" * 43)
        self.assertEqual(st, 401)

    def test_upload_with_spoofed_mime_rejected(self):
        tok, _ = login("77020000001", "doctor123")
        import base64
        evil = base64.b64encode(b"<html><script>alert(1)</script></html>").decode()
        st, res = call("POST", "/v1/doctor/appointments/5003/files", {"mime": "image/png", "data": evil}, tok, "c1")
        self.assertEqual(st, 422, res)
        png = base64.b64encode(gateway.pngs.signature(9)).decode()
        st, res = call("POST", "/v1/doctor/appointments/5003/files", {"mime": "image/png", "data": png}, tok, "c1")
        self.assertEqual(st, 200, res)

    def test_bad_content_length(self):
        import http.client
        c = http.client.HTTPConnection("127.0.0.1", GW.server_address[1], timeout=5)
        c.putrequest("POST", "/v1/auth/login")
        c.putheader("Content-Type", "application/json")
        c.putheader("Content-Length", "-1")
        c.endheaders()
        self.assertEqual(c.getresponse().status, 400)  # не зависает на чтении «до конца»

    def test_security_headers(self):
        req = urllib.request.Request(BASE + "/v1/health")
        with urllib.request.urlopen(req) as r:
            h = r.headers
        self.assertEqual(h["X-Content-Type-Options"], "nosniff")
        self.assertEqual(h["X-Frame-Options"], "DENY")
        self.assertIn("default-src 'none'", h["Content-Security-Policy"])
        self.assertEqual(h["Cache-Control"], "no-store")
        self.assertNotIn("Python", h.get("Server", ""))

    def test_sql_injection_in_login(self):
        st, res = call("POST", "/v1/auth/login", {"phone": "' OR 1=1 --", "password": "' OR '1'='1"})
        self.assertIn(st, (401, 422, 429))  # отклонено, база не тронута
        login("77010000001", "patient123")

    def test_ip_flood_limited(self):
        lim = gateway.IpLimiter(5, 60)
        self.assertTrue(all(lim.allow("10.0.0.1") for _ in range(5)))
        self.assertFalse(lim.allow("10.0.0.1"))
        self.assertTrue(lim.allow("10.0.0.2"))  # другой адрес не страдает

    def test_admin_requires_key(self):
        st, _ = call("GET", "/admin?key=wrong")
        self.assertEqual(st, 403)


class DemoStand(unittest.TestCase):
    """Публичный стенд для жюри: у каждого проверяющего своя карта, веб-версия, страница /jury."""

    def test_guest_patient_isolated_and_booked(self):
        st, a = call("POST", "/v1/demo/start", {"role": "patient"})
        self.assertEqual(st, 200, a)
        st, b = call("POST", "/v1/demo/start", {"role": "patient"})
        self.assertNotEqual(a["me"]["phone"], b["me"]["phone"])
        self.assertEqual({c["clinic_id"] for c in a["me"]["roles"]["patient"]}, {"c1", "c2"})
        st, appts = call("GET", "/v1/patient/appointments", token=a["access_token"], clinic="c1")
        self.assertEqual(st, 200, appts)
        mine = [x["id"] for x in appts["items"]]
        self.assertTrue(mine, "гостю создаётся запись к демо-врачу")
        st, other = call("GET", f"/v1/patient/appointments/{mine[0]}", token=b["access_token"], clinic="c1")
        self.assertEqual(st, 404)  # второй проверяющий чужую запись не видит
        st, inbox = call("GET", "/v1/demo/inbox", token=a["access_token"])
        self.assertTrue(any(a["demo"]["password"] in m["text"] for m in inbox["items"]))
        login(a["me"]["phone"], a["demo"]["password"])  # пароль из «WhatsApp» работает
        st, d = call("POST", "/v1/demo/start", {"role": "doctor"})
        day_ = appts["items"][0]["start"][:10]
        st, sch = call("GET", f"/v1/doctor/schedule?date={day_}", token=d["access_token"], clinic="c1")
        self.assertIn(mine[0], [x["id"] for x in sch["items"]])  # врач видит запись проверяющего

    def test_inbox_only_own_messages(self):
        st, a = call("POST", "/v1/demo/start", {"role": "patient"})
        st, inbox = call("GET", "/v1/demo/inbox", token=a["access_token"])
        self.assertTrue(inbox["items"])
        tok, _ = login("77010000001", "patient123")
        st, mine = call("GET", "/v1/demo/inbox", token=tok)
        self.assertFalse(any(a["demo"]["password"] in m["text"] for m in mine["items"]))

    def test_public_config(self):
        st, c = call("GET", "/v1/public/config")
        self.assertEqual(c["demo"], True)

    def test_web_app_served_with_csp(self):
        with urllib.request.urlopen(BASE + "/booking/step") as r:  # маршрут SPA отдаёт index.html
            body = r.read().decode()
            csp = r.headers["Content-Security-Policy"]
        self.assertIn("id=root", body)
        self.assertIn("'sha256-", csp)          # встроенный скрипт разрешён только по хэшу
        self.assertNotIn("unsafe-eval", csp)
        self.assertIn("connect-src 'self'", csp)

    def test_web_path_traversal_blocked(self):
        import http.client
        c = http.client.HTTPConnection("127.0.0.1", GW.server_address[1], timeout=5)
        c.request("GET", "/../secret.txt")
        r = c.getresponse()
        self.assertNotIn(b"top secret", r.read())
        c.request("GET", "/%2e%2e/secret.txt")
        r = c.getresponse()
        self.assertNotIn(b"top secret", r.read())

    def test_jury_page(self):
        with urllib.request.urlopen(BASE + "/jury") as r:  # ведёт сразу в приложение
            self.assertIn("id=root", r.read().decode())
        with urllib.request.urlopen(BASE + "/about") as r:
            page = r.read().decode()
        self.assertIn("Открыть приложение", page)
        self.assertNotIn("{{APK}}", page)


class ExpoGoAndApk(unittest.TestCase):
    """iPhone открывает стенд через Expo Go (протокол expo-updates), Android скачивает APK."""

    def test_manifest_for_expo_go(self):
        import base64
        import hashlib
        req = urllib.request.Request(BASE + "/expo", headers={
            "expo-platform": "ios", "expo-protocol-version": "1",
            "accept": "application/expo+json;q=0.9, application/json;q=0.8"})
        with urllib.request.urlopen(req) as r:
            self.assertEqual(r.headers["expo-protocol-version"], "0")
            self.assertEqual(r.headers["expo-sfv-version"], "0")
            self.assertIn("application/expo+json", r.headers["Content-Type"])
            m = json.loads(r.read())
        self.assertEqual(m["runtimeVersion"], "exposdk:58.0.0")
        self.assertRegex(m["createdAt"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
        self.assertEqual(m["extra"]["expoClient"]["sdkVersion"], "58.0.0")
        body = urllib.request.urlopen(m["launchAsset"]["url"].replace(gateway.CFG.public_url, BASE)).read()
        self.assertEqual(m["launchAsset"]["hash"], base64.urlsafe_b64encode(hashlib.sha256(body).digest()).decode().rstrip("="))
        self.assertEqual(m["assets"][0]["fileExtension"], ".ttf")

    def test_manifest_multipart_like_dev_server(self):
        req = urllib.request.Request(BASE + "/expo", headers={"expo-platform": "ios", "accept": "multipart/mixed,application/expo+json,application/json"})
        with urllib.request.urlopen(req) as r:
            self.assertTrue(r.headers["Content-Type"].startswith("multipart/mixed; boundary="))
            body = r.read().decode()
        self.assertIn('name="manifest"', body)
        self.assertIn('"launchAsset"', body)

    def test_manifest_requires_platform(self):
        req = urllib.request.Request(BASE + "/expo", headers={"expo-platform": "web"})
        try:
            urllib.request.urlopen(req)
            self.fail("web не поддерживается")
        except urllib.error.HTTPError as e:
            self.assertEqual(e.code, 404)
        st, _ = call("GET", "/expo/metadata.json")  # служебные файлы не отдаются
        self.assertEqual(st, 404)

    def test_apk_download_and_install_page(self):
        with urllib.request.urlopen(BASE + "/download/mydoc.apk") as r:
            self.assertEqual(r.headers["Content-Type"], "application/vnd.android.package-archive")
            self.assertEqual(r.read(), b"PK-fake-apk")
        with urllib.request.urlopen(BASE + "/install") as r:
            page = r.read().decode()
        self.assertIn("exps://", page)
        self.assertIn("/download/mydoc.apk", page)


if __name__ == "__main__":
    unittest.main(verbosity=2)


class RealModeSeed(unittest.TestCase):
    """Вход по выданным заказчиком учёткам: пароль из SEED_ACCOUNTS, карта пациента — по телефону в МИС."""

    def test_seed_patient_and_doctor(self):
        os.environ["SEED_ACCOUNTS"] = "+7 (701) 000-00-02:Real-Pass1; +79991234561:Doc-Pass2:doctor:12"
        try:
            gateway.seed_accounts()
        finally:
            del os.environ["SEED_ACCOUNTS"]
        tok, res = login("87010000002", "Real-Pass1")
        self.assertEqual([c["clinic_id"] for c in res["me"]["roles"]["patient"]], ["c1"])
        st, prof = call("GET", "/v1/patient/profile", token=tok, clinic="c1")
        self.assertEqual(st, 200, prof)
        tok, res = login("+79991234561", "Doc-Pass2")
        self.assertTrue(res["me"]["roles"]["doctor"])

    def test_pay_page_without_cash_does_not_post(self):
        c = gateway.CFG.clinics["c1"]
        saved = c.pop("cash_by_branch")
        try:
            gateway.DB.x("INSERT OR REPLACE INTO pay_sessions(token, clinic_id, patient_id, journal_id, branch_id, master_id,"
                         " amount, status, created) VALUES('t-nocash','c1',101,1,1,11,5000,'new',0)")
            code, page = gateway.page_pay("t-nocash", confirm=True)
            self.assertIn("в клинике", page)
            self.assertEqual(gateway.DB.one("SELECT status FROM pay_sessions WHERE token='t-nocash'")["status"], "new")
        finally:
            c["cash_by_branch"] = saved


class DoctorsCatalog(unittest.TestCase):
    def test_catalog_from_booking_data(self):
        tok, _ = login("77010000001", "patient123")
        for _ in range(50):
            st, r = call("GET", "/v1/patient/doctors", token=tok, clinic="c1")
            self.assertEqual(st, 200, r)
            if r["ready"]:
                break
            time.sleep(0.1)
        self.assertTrue(r["ready"])
        names = {d["name"] for d in r["items"]}
        self.assertIn("Ахметов Ерлан Серикович", names)
        d = next(x for x in r["items"] if x["name"] == "Ахметов Ерлан Серикович")
        self.assertTrue(d["position"] and d["services"] and d["branches"])


class AiFeatures(unittest.TestCase):
    """ИИ-навигатор и подготовка врача: с моделью (фейковый OpenAI-совместимый сервер) и без ключа."""

    @classmethod
    def setUpClass(cls):
        from http.server import BaseHTTPRequestHandler

        class Fake(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                sys_ = body["messages"][0]["content"]
                cls.seen = body["messages"][1]["content"]
                if "навигатор" in sys_:
                    content = '{"specialty": "УЗИ органов брюшной полости", "reason": "Нужно УЗИ", "urgent": false, "prepare": ["Натощак"]}'
                else:
                    content = '{"summary": "Боль в горле", "ask": ["Температура?"], "flags": []}'
                out = json.dumps({"choices": [{"message": {"content": content}}]}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(out)

        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.srv.server_address[1]}/v1"

    def test_triage_with_model_returns_real_doctors(self):
        os.environ.update(AI_API_KEY="k", AI_BASE_URL=self.url)
        try:
            tok, _ = login("77010000001", "patient123")
            st, r = call("POST", "/v1/patient/ai/triage", {"text": "болит живот, хочу проверить"}, token=tok, clinic="c1")
        finally:
            del os.environ["AI_API_KEY"], os.environ["AI_BASE_URL"]
        self.assertEqual(st, 200, r)
        self.assertEqual((r["source"], r["specialty"]), ("ai", "УЗИ органов брюшной полости"))
        self.assertTrue(r["doctors"] and all(d["service"]["name"] == r["specialty"] for d in r["doctors"]))
        self.assertNotIn("7701", self.seen)  # в модель не уходит телефон

    def test_triage_without_key_and_urgent(self):
        tok, _ = login("77010000001", "patient123")
        st, r = call("POST", "/v1/patient/ai/triage", {"text": "сильно давит в груди, задыхаюсь"}, token=tok, clinic="c1")
        self.assertEqual(st, 200, r)
        self.assertEqual(r["source"], "rules")
        self.assertTrue(r["urgent"])

    def test_doctor_brief_only_own_appointment(self):
        tok, _ = login("77010000001", "patient123")
        st, appts = call("GET", "/v1/patient/appointments", token=tok, clinic="c1")
        a = appts["items"][0]
        call("PUT", f"/v1/patient/appointments/{a['id']}/questionnaire",
             {"values": {"complaints": "болит горло", "allergies": "пенициллин"}}, token=tok, clinic="c1")
        doc_phone = {11: "77020000001", 12: "77020000002"}[a["doctor"]["id"]]
        dtok, _ = login(doc_phone, "doctor123")
        st, b = call("GET", f"/v1/doctor/appointments/{a['id']}/ai-brief", token=dtok, clinic="c1")
        self.assertEqual(st, 200, b)
        self.assertTrue(b["has_questionnaire"])
        self.assertIn("пенициллин", " ".join(b["flags"]))
        other = "77020000002" if doc_phone == "77020000001" else "77020000001"
        otok, _ = login(other, "doctor123")
        st, _ = call("GET", f"/v1/doctor/appointments/{a['id']}/ai-brief", token=otok, clinic="c1")
        self.assertEqual(st, 404)

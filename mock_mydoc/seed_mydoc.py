"""Демо-данные эмулятора (вымышленные)."""
import datetime as dt

TZ = dt.timezone(dt.timedelta(hours=5))


def day(offset: int) -> str:
    return (dt.datetime.now(TZ).date() + dt.timedelta(days=offset)).isoformat()


def ts(offset: int, hhmm: str) -> str:
    return f"{day(offset)} {hhmm}:00"


def upcoming_slot():
    now = dt.datetime.now(TZ)
    t = (now + dt.timedelta(minutes=60 + (30 - now.minute % 30))).replace(second=0, microsecond=0)
    if now.weekday() <= 5 and dt.time(9, 0) <= t.time() <= dt.time(16, 30) and t.date() == now.date():
        return t.date().isoformat(), t.strftime("%H:%M:%S"), (t + dt.timedelta(minutes=30)).strftime("%H:%M:%S")
    d = now.date() + dt.timedelta(days=1)
    while d.weekday() > 5:
        d += dt.timedelta(days=1)
    return d.isoformat(), "11:30:00", "12:00:00"


def _worktime(user_id, branch_id, weekdays, start, end, days_ahead=21, days_back=40):
    rows = []
    today = dt.datetime.now(TZ).date()
    for i in range(-days_back, days_ahead + 1):
        d = today + dt.timedelta(days=i)
        if d.weekday() not in weekdays:
            continue
        sh, sm = map(int, start.split(":"))
        eh, em = map(int, end.split(":"))
        t_from = int(dt.datetime(d.year, d.month, d.day, sh, sm, tzinfo=TZ).timestamp())
        t_to = int(dt.datetime(d.year, d.month, d.day, eh, em, tzinfo=TZ).timestamp())
        rows.append({"user_id": user_id, "doc_id": user_id, "branch_id": branch_id, "day": d.isoformat(),
                     "time_from": t_from, "time_to": t_to, "is_staff": 1})
    return rows


def build() -> dict:
    up_day, up_from, up_to = upcoming_slot()
    north = {
        "name": "Тестовая клиника «Север»",
        "branches": [
            {"id": 1, "name": "Центральный филиал", "short_name": "Центр", "director": "Директор Тестов", "bin": "000000000001"},
            {"id": 2, "name": "Северный филиал", "short_name": "Север", "director": "Директор Тестов", "bin": "000000000001"},
        ],
        "users": [
            {"id": 11, "fullname": "Ахметов Ерлан Серикович", "username": "akhmetov", "position": "Терапевт"},
            {"id": 12, "fullname": "Смирнова Ольга Викторовна", "username": "smirnova", "position": "Врач УЗИ"},
        ],
        "categories": [{"id": 1, "name": "Консультации"}, {"id": 2, "name": "Диагностика"}],
        "services": [
            {"id": 201, "name": "Консультация терапевта", "cost": 8000, "duration": 1800, "category_id": 1, "online": 1},
            {"id": 202, "name": "УЗИ органов брюшной полости", "cost": 12000, "duration": 1800, "category_id": 2, "online": 1},
            {"id": 203, "name": "Справка о состоянии здоровья", "cost": 3000, "duration": 1800, "category_id": 1, "online": 1},
        ],
        "staff_services": {11: [201, 203], 12: [202]},
        "staff_branches": {11: [1], 12: [1, 2]},
        "worktime": _worktime(11, 1, [0, 1, 2, 3, 4, 5], "09:00", "17:00")
        + _worktime(12, 1, [0, 2, 4], "08:00", "14:00")
        + _worktime(12, 2, [1, 3], "08:00", "14:00"),
        "patients": [
            {"id": 101, "branch_id": 1, "fio": "Сапарова Айгерим Болатовна", "dob": "1995-01-01", "sex": 2,
             "phone": "77010000001", "iin": "950101450123", "resident": 1, "online_access": 1, "send_notice": 1,
             "createdate": ts(-120, "10:00"), "last_update_time": ts(-30, "10:00")},
            {"id": 102, "branch_id": 1, "fio": "Петров Иван Сергеевич", "dob": "1988-05-15", "sex": 1,
             "phone": "77010000002", "iin": "880515350456", "resident": 1, "online_access": 1, "send_notice": 1,
             "createdate": ts(-60, "10:00"), "last_update_time": ts(-60, "10:00")},
        ],
        "journal": [
            {"id": 5001, "patient_id": 101, "branch_id": 1, "master_id": 11, "day": day(-30), "timefrom": "10:00:00",
             "timeto": "10:30:00", "status": 2, "rec_status": 1, "comment": "", "services": [201]},
            {"id": 5002, "patient_id": 101, "branch_id": 1, "master_id": 12, "day": day(-29), "timefrom": "09:00:00",
             "timeto": "09:30:00", "status": 2, "rec_status": 1, "comment": "", "services": [202]},
            {"id": 5003, "patient_id": 102, "branch_id": 1, "master_id": 11, "day": day(0), "timefrom": "10:00:00",
             "timeto": "10:30:00", "status": 1, "rec_status": 1, "comment": "", "services": [201]},
            {"id": 5004, "patient_id": 101, "branch_id": 1, "master_id": 11, "day": up_day, "timefrom": up_from,
             "timeto": up_to, "status": 4, "rec_status": 1, "comment": "", "services": [201]},
            {"id": 5005, "patient_id": 101, "branch_id": 2, "master_id": 12, "day": day(2), "timefrom": "09:30:00",
             "timeto": "10:00:00", "status": 1, "rec_status": 1, "comment": "", "services": [202]},
        ],
        "patient_seeing": [
            {"id": 7001, "patient_id": 101, "user_id": 11, "branch_id": 1, "create_date": ts(-30, "10:25"), "status": 1,
             "details": [
                 {"detail_id": 1, "group_num": 1, "group_name": "Жалобы", "data": "Кашель, температура до 37,8 три дня"},
                 {"detail_id": 2, "group_num": 2, "group_name": "Диагноз", "data": "ОРВИ, острый фарингит (J02.9)"},
                 {"detail_id": 3, "group_num": 3, "group_name": "Рекомендации", "data": "Домашний режим, обильное питьё, парацетамол при t > 38,5"},
             ]},
            {"id": 7002, "patient_id": 101, "user_id": 12, "branch_id": 1, "create_date": ts(-29, "09:25"), "status": 1,
             "details": [
                 {"detail_id": 1, "group_num": 1, "group_name": "УЗИ ОБП", "data": "Печень 128 мм, структура однородная"},
                 {"detail_id": 2, "group_num": 2, "group_name": "Заключение", "data": "Перегиб желчного пузыря. Патологии не выявлено."},
             ]},
        ],
        "payments": [
            {"id": 9001, "number": "seed-1", "branch_id": 1, "cl_id": 101, "record_id": 5001, "money": 8000,
             "status": 1, "cbitem_type": "income", "date": ts(-30, "10:30"), "cash_id": 1, "master_id": 11},
        ],
        "cashboxes": [{"id": 1, "branch_id": 1, "name": "Касса Kaspi"}, {"id": 2, "branch_id": 2, "name": "Касса WebKassa"}],
    }

    south = {
        "name": "Тестовая клиника «Юг»",
        "branches": [
            {"id": 3, "name": "Главный корпус", "short_name": "Главный", "director": "Директор Демо", "bin": "000000000002"},
        ],
        "users": [
            {"id": 21, "fullname": "Ахметов Ерлан Серикович", "username": "akhmetov", "position": "Терапевт"},
            {"id": 22, "fullname": "Касымов Арман Нурланович", "username": "kassymov", "position": "Терапевт"},
        ],
        "categories": [{"id": 1, "name": "Консультации"}],
        "services": [
            {"id": 301, "name": "Консультация терапевта", "cost": 9000, "duration": 1800, "category_id": 1, "online": 1},
            {"id": 302, "name": "Справка о состоянии здоровья", "cost": 3500, "duration": 1800, "category_id": 1, "online": 1},
        ],
        "staff_services": {21: [301], 22: [301, 302]},
        "staff_branches": {21: [3], 22: [3]},
        "worktime": _worktime(21, 3, [0, 1, 2, 3, 4], "14:00", "19:00")
        + _worktime(22, 3, [0, 1, 2, 3, 4, 5], "09:00", "18:00"),
        "patients": [
            # тот же id 101, что и в «Севере», но другой человек
            {"id": 101, "branch_id": 3, "fio": "Смирнова Ольга Викторовна", "dob": "1985-07-20", "sex": 2,
             "phone": "77020000002", "iin": "850720400222", "resident": 1, "online_access": 1, "send_notice": 1,
             "createdate": ts(-200, "10:00"), "last_update_time": ts(-200, "10:00")},
            {"id": 102, "branch_id": 3, "fio": "Сапарова Айгерим Болатовна", "dob": "1995-01-01", "sex": 2,
             "phone": "77010000001", "iin": "950101450123", "resident": 1, "online_access": 1, "send_notice": 1,
             "createdate": ts(-20, "10:00"), "last_update_time": ts(-14, "10:00")},
        ],
        "journal": [
            {"id": 5001, "patient_id": 102, "branch_id": 3, "master_id": 22, "day": day(-14), "timefrom": "11:00:00",
             "timeto": "11:30:00", "status": 2, "rec_status": 1, "comment": "", "services": [302]},
            {"id": 5002, "patient_id": 101, "branch_id": 3, "master_id": 21, "day": day(0), "timefrom": "15:00:00",
             "timeto": "15:30:00", "status": 1, "rec_status": 1, "comment": "", "services": [301]},
        ],
        "patient_seeing": [
            {"id": 7001, "patient_id": 102, "user_id": 22, "branch_id": 3, "create_date": ts(-14, "11:15"), "status": 1,
             "details": [
                 {"detail_id": 1, "group_num": 1, "group_name": "Справка", "data": "Для бассейна. Противопоказаний не выявлено."},
             ]},
        ],
        "payments": [
            {"id": 9001, "number": "seed-1", "branch_id": 3, "cl_id": 102, "record_id": 5001, "money": 3500,
             "status": 1, "cbitem_type": "income", "date": ts(-14, "11:20"), "cash_id": 3, "master_id": 22},
        ],
        "cashboxes": [{"id": 3, "branch_id": 3, "name": "Касса Kaspi"}],
    }

    return {"mock-north-token": north, "mock-south-token": south}

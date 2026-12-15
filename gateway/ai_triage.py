"""ИИ-навигатор «К какому врачу?»: по жалобе выбирает специальность из реального каталога клиники.

В языковую модель уходит только текст жалобы и список специальностей клиники — без ФИО, телефона, ИИН.
Без ключа (или при ошибке модели) работает запасной разбор по ключевым словам, чтобы сценарий не ломался.
Это навигация по записи, а не диагноз.
"""
import json
import os
import re
import urllib.request

URGENT = ["боль в груди", "давит в груди", "жжение в груди", "задыха", "не могу дышать", "трудно дышать",
          "потерял сознание", "потеря сознания", "обморок", "судорог", "кровотечен", "онемела половина",
          "перекосило лицо", "невнятная речь", "инсульт", "инфаркт", "сильная травма", "отравлен",
          "высокая температура у ребенка", "температура 40", "суицид", "покончить с собой"]

# ключевые слова → признаки специальности (ищем подстроку в названии должности врача)
RULES = [
    (["горл", "ухо", "уши", "уха", "нос ", "насморк", "заложен", "гайморит", "синусит", "миндал", "слух"],
     ["лор", "оторинолар"]),
    (["зуб", "десн", "кариес", "пломб", "челюст"], ["стомат", "дантист"]),
    (["глаз", "зрени", "видеть", "линз", "очки"], ["офтальм", "окулист"]),
    (["кож", "сып", "прыщ", "акне", "зуд", "родинк", "экзем", "лишай", "псориаз"], ["дерматол"]),
    (["сердц", "давлен", "пульс", "аритми", "тахикард", "одышк"], ["кардиол", "терапевт"]),
    (["голов", "мигрен", "головокруж", "онемен", "спин", "поясниц", "шея", "шеи", "нерв", "бессонниц"],
     ["невролог", "невропатол"]),
    (["живот", "желуд", "изжог", "тошн", "рвот", "стул", "запор", "диаре", "печен", "кишеч"],
     ["гастроэнт", "терапевт"]),
    (["сустав", "колен", "перелом", "ушиб", "растяжен", "травм", "плеч", "локт", "порез", "рана ", "ожог", "грыж", "фурункул"],
     ["травмат", "ортопед", "хирург"]),
    (["беремен", "менстру", "месячн", "гинек", "выделени", "молочн"], ["гинеколог", "акушер", "скрининг"]),
    (["мочеисп", "почк", "простат", "потенци"], ["уролог", "нефролог"]),
    (["щитовид", "сахар", "диабет", "гормон", "вес "], ["эндокрин"]),
    (["ребен", "ребён", "малыш", "дочь", "сын "], ["педиатр"]),
    (["узи", "ультразвук", "скрининг"], ["узи", "ультразв", "скрининг"]),
    (["анализ", "кровь сдать", "сдать кровь"], ["лаборат", "терапевт"]),
    (["тревог", "депресс", "стресс", "паник"], ["психотерап", "психиатр", "психолог", "невролог"]),
    (["кашель", "температур", "простуд", "орви", "грипп", "слабост", "озноб", "бронхит"], ["терапевт", "пульмонол"]),
]


def is_urgent(text):
    t = text.lower()
    return any(k in t for k in URGENT)


HOME = ("на дом", "выезд", "вызов")


def _score(option, text):
    """Чем больше слов жалобы в названии услуги, тем лучше; выезд на дом — только если о нём просили."""
    o = option.lower().replace("ё", "е")
    words = [w for w in re.findall(r"[а-яa-z]{4,}", text) if w not in ("болит", "болят", "очень", "сильно", "хочу")]
    sc = sum(2 for w in words if w[:5] in o)
    wants_home = any(k in text for k in ("на дом", "домой", "вызвать", "выезд", "не могу прийти"))
    if any(h in o for h in HOME):
        sc += 3 if wants_home else -5
    if "консульт" in o or "прием" in o or "приём" in o:
        sc += 1
    if "онлайн" in o and "онлайн" not in text:
        sc -= 1
    return sc


def pick_by_rules(text, specialties):
    t = " " + text.lower().replace("ё", "е") + " "
    for words, marks in RULES:
        if any(w in t for w in words):
            for m in marks:
                hits = [s for s in specialties if m in s.lower().replace("ё", "е")]
                if hits:
                    return max(hits, key=lambda s: _score(s, t)), "Подобрано по ключевым словам в описании"
    general = [s for s in specialties if "терапевт" in s.lower()] or \
              [s for s in specialties if any(k in s.lower() for k in ("консульт", "прием", "приём"))] or specialties
    hit = max(general, key=lambda s: _score(s, t)) if general else None
    return hit, "Начните с этой консультации: врач осмотрит и при необходимости направит к нужному специалисту"


def chat_json(system, user, timeout=20, max_tokens=400):
    """Запрос к модели через OpenAI-совместимый API (Groq, Gemini, OpenAI…); None — если ключ не задан."""
    key = os.environ.get("AI_API_KEY", "").strip()
    if not key:
        return None
    base = os.environ.get("AI_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
    model = os.environ.get("AI_MODEL", "llama-3.3-70b-versatile")
    body = json.dumps({"model": model, "temperature": 0.2, "max_tokens": max_tokens,
                       "response_format": {"type": "json_object"},
                       "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}).encode()
    req = urllib.request.Request(base + "/chat/completions", data=body, method="POST",
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + key})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = json.loads(r.read())
    raw = data["choices"][0]["message"]["content"]
    m = re.search(r"\{.*\}", raw, re.S)
    return json.loads(m.group(0) if m else raw)


def ask_model(text, specialties, timeout=20):
    system = (
        "Ты — навигатор записи медицинской клиники. Ты НЕ ставишь диагноз и НЕ назначаешь лечение. "
        "По жалобе пациента выбери ОДИН вариант строго из списка услуг клиники (обычно консультацию нужного врача, "
        "а не выезд на дом, если пациент о нём не просил) и коротко объясни выбор простым языком. "
        "Если есть признаки неотложного состояния (боль или давление в груди, затруднённое дыхание, потеря сознания, "
        "судороги, сильное кровотечение, признаки инсульта, мысли о самоубийстве) — urgent=true. "
        "Ответь только JSON: {\"specialty\": \"<точно как в списке>\", \"reason\": \"<1-2 предложения>\", "
        "\"urgent\": true|false, \"prepare\": [\"<что взять или сделать перед приёмом, до 3 пунктов>\"]}"
    )
    user = "Услуги клиники: " + "; ".join(specialties) + "\nЖалоба пациента: " + text
    out = chat_json(system, user, timeout)
    if not out:
        return None
    spec = str(out.get("specialty") or "").strip()
    exact = next((s for s in specialties if s.lower() == spec.lower()), None)
    loose = exact or next((s for s in specialties if spec and (spec.lower() in s.lower() or s.lower() in spec.lower())), None)
    if not loose:
        return None
    prep = [str(x)[:140] for x in (out.get("prepare") or []) if str(x).strip()][:3]
    return {"specialty": loose, "reason": str(out.get("reason") or "")[:400], "urgent": bool(out.get("urgent")),
            "prepare": prep}


def triage(text, specialties):
    text = re.sub(r"\s+", " ", str(text or "")).strip()[:600]
    urgent = is_urgent(text)
    res, source = None, "rules"
    try:
        res = ask_model(text, specialties)
        if res:
            source = "ai"
    except Exception as e:  # noqa: BLE001 — модель недоступна: отвечаем по правилам
        print(f"[!] ИИ-навигатор: {type(e).__name__}")
    if not res:
        spec, why = pick_by_rules(text, specialties)
        res = {"specialty": spec, "reason": why, "urgent": False, "prepare": []}
    res["urgent"] = bool(res.get("urgent")) or urgent
    res["source"] = source
    return res


LABELS = {"complaints": "Жалобы", "since_when": "Давность", "chronic": "Хронические заболевания",
          "medications": "Лекарства", "allergies": "Аллергии"}


def brief(answers, service, history, visits=()):
    """Подготовка врача к приёму по анкете. В модель — только ответы анкеты и названия прошлых услуг, без ФИО и ИИН."""
    filled = {k: str(v).strip()[:600] for k, v in (answers or {}).items() if k in LABELS and str(v or "").strip()}
    lines = [f"{LABELS[k]}: {v}" for k, v in filled.items()]
    res, source = None, "rules"
    visits = list(visits)
    past = (f"Был(а) в клинике {len(visits)} раз(а), последний визит {visits[-1][0]}"
            + (f" — {visits[-1][1]}" if visits[-1][1] else "")) if visits else "Первый визит в клинику"
    if filled or service:
        system = ("Ты помогаешь врачу подготовиться к приёму. Не ставь диагноз и не назначай лечение. "
                  "По анкете пациента дай: summary — суть жалоб в 1-2 предложениях; ask — до 3 уточняющих вопросов "
                  "врача пациенту; flags — на что обратить внимание (аллергии, взаимодействие лекарств, тревожные "
                  "признаки), до 3 пунктов, пусто если нечего. Отвечай по-русски, коротко. "
                  "Только JSON: {\"summary\": \"…\", \"ask\": [\"…\"], \"flags\": [\"…\"]}")
        user = (f"Услуга: {service}\n{past}\nПрошлые услуги: {', '.join(history[:8]) or 'нет'}\nАнкета:\n"
                + ("\n".join(lines) if lines else "не заполнена — подскажи, что спросить по этой услуге"))
        try:
            out = chat_json(system, user, max_tokens=500)
            if out and out.get("summary"):
                res = {"summary": str(out["summary"])[:500],
                       "ask": [str(x)[:200] for x in (out.get("ask") or [])][:3],
                       "flags": [str(x)[:200] for x in (out.get("flags") or [])][:3]}
                source = "ai"
        except Exception as e:  # noqa: BLE001
            print(f"[!] ИИ-подготовка: {type(e).__name__}")
    if not res:
        flags = []
        if filled.get("allergies") and filled["allergies"].lower() not in ("нет", "нету", "-", "не знаю"):
            flags.append(f"Аллергия: {filled['allergies']}")
        if filled.get("medications") and filled["medications"].lower() not in ("нет", "-"):
            flags.append(f"Принимает: {filled['medications']}")
        ask = []
        if not filled.get("since_when"):
            ask.append("Как давно появились жалобы и что им предшествовало?")
        if not filled.get("medications"):
            ask.append("Какие лекарства принимаете сейчас?")
        if not filled.get("allergies"):
            ask.append("Есть ли аллергия на лекарства?")
        if not filled:
            ask = ["С какой целью пришли на приём, есть ли направление?", "Что беспокоит сейчас и как давно?",
                   "Есть ли аллергия на лекарства?"]
        summary = filled.get("complaints") or f"Анкета не заполнена. {past}."
        if filled.get("complaints"):
            summary += f" {past}."
        res = {"summary": summary, "ask": ask[:3], "flags": flags[:3]}
    if is_urgent(" ".join(filled.values())):
        res["flags"] = ["Есть признаки возможного неотложного состояния — оцените в первую очередь"] + res["flags"][:2]
    res["source"] = source
    res["has_questionnaire"] = bool(filled)
    return res

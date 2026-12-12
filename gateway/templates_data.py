"""Шаблоны протоколов и анкета перед приёмом."""

TEMPLATES = [
    {
        "id": "t_therapist",
        "name": "Консультация терапевта",
        "match": ["терапевт", "консультац", "приём", "прием"],
        "sections": [
            {"title": "Жалобы и анамнез", "fields": [
                {"key": "complaints", "label": "Жалобы", "type": "textarea", "required": True, "prefill_from": "complaints"},
                {"key": "anamnesis", "label": "Анамнез заболевания", "type": "textarea", "prefill_from": "since_when"},
                {"key": "chronic", "label": "Хронические заболевания", "type": "textarea", "prefill_from": "chronic"},
                {"key": "medications", "label": "Принимаемые препараты", "type": "textarea", "prefill_from": "medications"},
                {"key": "allergies", "label": "Аллергии", "type": "text", "prefill_from": "allergies"},
            ]},
            {"title": "Объективный осмотр", "fields": [
                {"key": "temperature", "label": "Температура", "type": "number", "unit": "°C", "min": 34, "max": 43},
                {"key": "bp", "label": "АД", "type": "text", "pattern": r"^\d{2,3}/\d{2,3}$", "hint": "120/80"},
                {"key": "pulse", "label": "Пульс", "type": "number", "unit": "уд/мин", "min": 20, "max": 250},
                {"key": "condition", "label": "Общее состояние", "type": "select", "required": True,
                 "options": ["удовлетворительное", "средней тяжести", "тяжёлое"]},
                {"key": "exam", "label": "Данные осмотра", "type": "textarea"},
            ]},
            {"title": "Заключение", "fields": [
                {"key": "diagnosis", "label": "Диагноз", "type": "text", "required": True},
                {"key": "icd10", "label": "Код МКБ-10", "type": "text", "pattern": r"^[A-Z]\d{2}(\.\d{1,2})?$", "hint": "J02.9"},
                {"key": "prescriptions", "label": "Назначения", "type": "list", "item_fields": [
                    {"key": "drug", "label": "Препарат", "type": "text", "required": True},
                    {"key": "dose", "label": "Доза", "type": "text"},
                    {"key": "frequency", "label": "Кратность", "type": "text"},
                    {"key": "days", "label": "Дней", "type": "number", "min": 1, "max": 365},
                ]},
                {"key": "recommendations", "label": "Рекомендации", "type": "textarea"},
                {"key": "next_visit", "label": "Повторный приём", "type": "date"},
            ]},
        ],
    },
    {
        "id": "t_us_abdomen",
        "name": "УЗИ органов брюшной полости",
        "match": ["узи", "ультразвук"],
        "sections": [
            {"title": "Печень", "fields": [
                {"key": "liver_size", "label": "Правая доля, КВР", "type": "number", "unit": "мм", "min": 50, "max": 250},
                {"key": "liver_echo", "label": "Эхогенность", "type": "select", "options": ["обычная", "повышена", "снижена"]},
                {"key": "liver_structure", "label": "Структура", "type": "select", "options": ["однородная", "неоднородная"]},
            ]},
            {"title": "Желчный пузырь и поджелудочная", "fields": [
                {"key": "gallbladder", "label": "Желчный пузырь", "type": "select",
                 "options": ["без особенностей", "перегиб", "конкременты", "удалён"]},
                {"key": "pancreas", "label": "Поджелудочная железа", "type": "textarea"},
            ]},
            {"title": "Селезёнка и почки", "fields": [
                {"key": "spleen", "label": "Селезёнка", "type": "number", "unit": "мм", "min": 50, "max": 250},
                {"key": "kidneys", "label": "Почки", "type": "textarea"},
            ]},
            {"title": "Заключение", "fields": [
                {"key": "conclusion", "label": "Заключение", "type": "textarea", "required": True},
                {"key": "media", "label": "Снимки и видео", "type": "media"},
            ]},
        ],
    },
    {
        "id": "t_certificate",
        "name": "Справка о состоянии здоровья",
        "match": ["справк"],
        "sections": [
            {"title": "Справка", "fields": [
                {"key": "purpose", "label": "Назначение", "type": "select", "required": True,
                 "options": ["по месту требования", "для работы", "для бассейна", "для учёбы"]},
                {"key": "result", "label": "Заключение", "type": "select", "required": True,
                 "options": ["практически здоров", "противопоказаний не выявлено", "имеются ограничения"]},
                {"key": "valid_until", "label": "Действительна до", "type": "date", "required": True},
                {"key": "note", "label": "Примечание", "type": "textarea"},
            ]},
        ],
    },
]

# Анкета перед приёмом (доп. функция): пациент заполняет до визита
QUESTIONNAIRE = {
    "title": "Анкета перед приёмом",
    "fields": [
        {"key": "complaints", "label": "Что вас беспокоит?", "type": "textarea", "required": True},
        {"key": "since_when", "label": "Как давно и как началось?", "type": "textarea"},
        {"key": "chronic", "label": "Хронические заболевания", "type": "textarea"},
        {"key": "medications", "label": "Какие лекарства принимаете сейчас?", "type": "textarea"},
        {"key": "allergies", "label": "Аллергии", "type": "text"},
    ],
}


def by_id(tid):
    return next((t for t in TEMPLATES if t["id"] == tid), None)


def guess_for_service(service_name: str):
    name = (service_name or "").lower()
    for t in TEMPLATES:
        if any(m in name for m in t["match"]):
            return t["id"]
    return TEMPLATES[0]["id"]


def public(t):
    return {k: v for k, v in t.items() if k != "match"}

import os, json, re, urllib.request

AI_BASE_URL = os.getenv("AI_BASE_URL", "http://docker.internal")
AI_MODEL = os.getenv("AI_MODEL", "qwen2.5:1.5b")

RULES = [
    ("Пункт В (Гостайна / ДСП)", ["гостайн", "секретн", "дсп", "для служебного пользования", "закрыт"]),
    ("Пункт Г / Д (Экспортный контроль ФСТЭК)", ["двойного назначения", "фстэк", "шифр", "криптограф", "бпла", "навигац", "радиолокац", "лазер", "токсин", "ядерн"]),
    ("Пункт Е (Объект ИС / Патентование)", ["патент", "ноу-хау", "изобретен", "полезн модель", "программ для эвм", "коммерческ тайн"]),
]

def _tokenize(s: str) -> set[str]:
    return {w for w in re.findall(r"[а-яёa-z0-9]{4,}", s.lower())}

def analyze_sensitive_fragments(text: str, examples: list[str] | None = None) -> dict:
    examples = examples or []
    # 1. Пробуем внешнюю/локальную Ollama с коротким таймаутом 4 сек (чтобы не вешать слабый сервер)
    try:
        few_shot = ("\nЭталоны КВЭК:\n" + "\n".join(f"- {e}" for e in examples[-6:])) if examples else ""
        prompt = (
            "Ты помощник эксперта КВЭК Сириус. Проверь текст на гостайну, ДСП, списки ФСТЭК и ИС (пункты А–Ж). "
            "Ответь в 3 коротких пунктах на русском." + few_shot + "\nТекст:\n" + text[:2500]
        )
        req = urllib.request.Request(
            f"{AI_BASE_URL}/chat/completions",
            data=json.dumps({"model": AI_MODEL, "messages": [{"role": "user", "content": prompt}], "temperature": 0.2}).encode("utf-8"),
            headers={"Content-Type": "application/json", "Authorization": "Bearer local"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=4) as r:
            ans = json.loads(r.read().decode("utf-8"))["choices"][0]["message"]["content"]
            return {"provider": f"Локальная LLM ({AI_MODEL}, эталонов: {len(examples)})", "summary": ans}
    except Exception:
        pass

    # 2. Лёгкий встроенный гибридный ИИ-анализатор (0 МБ доп. ОЗУ, работает на любом дешевом VPS)
    low = text.lower()
    findings = []
    for label, words in RULES:
        matched = [w for w in words if w in low]
        if matched:
            findings.append(f"• {label}: обнаружены маркеры ({', '.join(matched)}).")

    # Поиск похожих дообученных эталонов КВЭК по пересечению ключевых термов
    t_words = _tokenize(text)
    sim_hits = []
    for ex in examples:
        ex_words = _tokenize(ex)
        common = t_words & ex_words
        if len(common) >= 2:
            sim_hits.append((len(common), ex))
    sim_hits.sort(reverse=True)
    for _, ex in sim_hits[:2]:
        findings.append(f"• Совпадение с дообученным эталоном КВЭК: {ex}")

    if not findings:
        findings.append("• Пункты А, Б: стоп-маркеров гостайны, списков ФСТЭК и незащищённой ИС не выявлено.")
    if examples and not sim_hits:
        findings.append(f"• База дообучения активна (учтено эталонов КВЭК: {len(examples)}).")

    return {
        "provider": f"Встроенный гибридный ИИ КВЭК (Light-режим, эталонов: {len(examples)})",
        "summary": "\n".join(findings),
    }

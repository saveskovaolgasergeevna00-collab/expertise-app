import json, os, re, threading, urllib.request

AI_BASE_URL = os.getenv("AI_BASE_URL", "http://" + "host.docker.internal:11434")
AI_MODEL = os.getenv("AI_MODEL", "qwen2.5:1.5b")
_CPUS = os.cpu_count() or 2
_SEM = threading.Semaphore(1 if _CPUS <= 4 else 2)

OFFTOPIC = [r"погод", r"анекдот", r"рецепт", r"курс валют", r"гороскоп", r"белк[аиуе]", r"котик", r"собак", r"стих", r"как дела", r"привет$", r"кто ты"]
RULES = [
    ("Пункт В (Гостайна / ДСП)", ["гостайн", "секретн", "дсп", "для служебного пользования", "закрыт"]),
    ("Пункт Г / Д (Экспортный контроль ФСТЭК)", ["двойного назначения", "фстэк", "шифр", "криптограф", "бпла", "навигац", "радиолокац", "лазер", "токсин", "патоген", "ядерн"]),
    ("Пункт Е (Объект ИС / Патентование)", ["патент", "ноу-хау", "изобретен", "полезн модель", "программ для эвм", "коммерческ тайн"]),
]

def _server_prof() -> dict:
    ram = 1024
    try:
        with open("/proc/meminfo", encoding="utf-8") as f:
            for line in f:
                if line.startswith("MemAvailable:"):
                    ram = int(line.split()[1]) // 1024
                    break
    except Exception:
        pass
    low = ram < 1800 or _CPUS <= 2
    return {"ram": ram, "cpus": _CPUS, "low": low, "ctx": 1024 if low else 2048, "pred": 240 if low else 420, "chars": 2200 if low else 4500}

def _extract_citations(doc_text: str, reply_text: str) -> list[dict]:
    sents = [s.strip() for s in re.split(r"(?<=[.!?\n])\s+", doc_text or "") if len(s.strip()) >= 18]
    if not sents:
        return []
    ans_words = {w for w in re.findall(r"[а-яёa-z0-9-]{5,}", (reply_text or "").lower()) if w not in {"пункт", "пункты", "заявка", "заявки", "материал", "текст", "отсутствуют", "выявлено", "решение", "экспертиза"}}
    scored = []
    for s in sents:
        sl = s.lower()
        reason = "Подтверждение открытого характера (п. А–Б)"
        score = 0
        for lbl, words in RULES:
            if any(w in sl for w in words):
                reason = lbl
                score += 10
        overlap = sum(1 for w in ans_words if w in sl)
        score += overlap
        if score > 0:
            scored.append((score, s[:220], reason))
    scored.sort(key=lambda x: x[0], reverse=True)
    out, seen = [], set()
    for _, snip, rsn in scored:
        if snip not in seen:
            seen.add(snip)
            out.append({"snippet": snip, "reason": rsn})
        if len(out) >= 4:
            break
    if not out and sents:
        out.append({"snippet": sents[0][:220], "reason": "Ключевой фрагмент аннотации / заголовка"})
    return out

def chat_with_ai(app_context: str, user_message: str, allowed_directions: list[str] | None = None, examples: list[str] | None = None, history: list[dict] | None = None) -> dict:
    if any(re.search(p, user_message.lower().strip()) for p in OFFTOPIC):
        return {"provider": "🛡️ Фильтр регламента КВЭК", "reply": "Я отвечаю только на вопросы экспертизы заявок по чек-боксам А–Ж (ФСТЭК, гостайна, ИС).", "citations": [], "is_real_llm": False}

    prof = _server_prof()
    dirs = ", ".join(allowed_directions) if allowed_directions else "Математическая робототехника, Биология и медицина, ИИ"
    few = ("\nЭталоны КВЭК:\n" + "\n".join(f"- {e}" for e in (examples or [])[-5:])) if examples else ""
    sys_p = (
        f"Ты экспертный помощник Комиссии по экспортному контролю (КВЭК) Университета «Сириус». Утверждённые направления: {dirs}. "
        "Проанализируй приведённый ниже текст заявки и дай краткий структурированный вывод по пунктам А–Ж "
        "(А — нет гостайны, Б — нет товаров/технологий из списков ФСТЭК, В — есть гостайна/ДСП, Г — нужна лицензия ФСТЭК, "
        "Д — нужна внешняя экспертиза, Е — возможен патент/ИС, Ж — недостаточно сведений). "
        "Обязательно ссылайся на конкретные фразы и термины из текста документа. Отвечай чётко на русском языке." + few
    )
    if not _SEM.acquire(timeout=15):
        return {"provider": f"⏳ Очередь сервера ({prof['cpus']} CPU / {prof['ram']} МБ)", "reply": "Сервер занят запросами других экспертов. Повторите через 10 секунд.", "citations": [], "is_real_llm": False}
    try:
        msgs = [{"role": "system", "content": sys_p}, {"role": "user", "content": f"Текст документа заявки:\n{app_context[:prof['chars']]}"}]
        for h in (history or [])[-6:]:
            if h.get("role") in ("user", "assistant") and h.get("text"):
                msgs.append({"role": h["role"], "content": str(h["text"])[:800]})
        msgs.append({"role": "user", "content": user_message})

        req = urllib.request.Request(
            f"{AI_BASE_URL}/api/chat",
            data=json.dumps({
                "model": AI_MODEL,
                "messages": msgs,
                "stream": False,
                "options": {"temperature": 0.1, "num_ctx": prof["ctx"], "num_predict": prof["pred"], "num_thread": max(1, prof["cpus"] - 1)},
            }).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=90) as r:
            ans = json.loads(r.read().decode("utf-8"))["message"]["content"]
            mode = "Эконом VPS" if prof["low"] else "Стандарт"
            if any(c.get("reason", "").startswith("Пункт В") for c in _extract_citations(app_context, ans)):
                ans = "🚨 ВНИМАНИЕ (152-ФЗ / Закон о гостайне): обнаружены маркеры закрытых сведений (Пункт В). Прекратите работу в открытом контуре и передайте материал в РСП!\n\n" + ans
            return {"provider": f"🟢 Локальная ИИ {AI_MODEL} ({mode} · {prof['cpus']} CPU / {prof['ram']} МБ)", "reply": ans, "citations": _extract_citations(app_context, ans), "is_real_llm": True}
    except Exception:
        low = (app_context + " " + user_message).lower()
        hits = [f"• {lbl}: найдены маркеры ({', '.join(m)})." for lbl, w in RULES if (m := [x for x in w if x in low])]
        if not hits:
            hits.append("• Пункты А, Б: стоп-маркеров гостайны, списков ФСТЭК и ИС в тексте заявки не выявлено.")
        ans = "\n".join(hits)
        return {"provider": f"🟡 Офлайн-движок КВЭК ({prof['ram']} МБ ОЗУ)", "reply": ans, "citations": _extract_citations(app_context, ans), "is_real_llm": False}
    finally:
        _SEM.release()

def analyze_sensitive_fragments(text: str, examples: list[str] | None = None) -> dict:
    res = chat_with_ai(text, "Проведи краткую проверку по чек-боксам А–Ж.", examples=examples)
    return {"provider": res["provider"], "summary": res["reply"], "citations": res.get("citations", [])}

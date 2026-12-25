import os, json, urllib.request

AI_BASE_URL = os.getenv("AI_BASE_URL", "http://docker.internal")
AI_MODEL = os.getenv("AI_MODEL", "qwen2.5:1.5b")

def analyze_sensitive_fragments(text: str) -> dict:
    prompt = (
        "Ты помощник эксперта экспортного контроля Университета Сириус. "
        "Кратко проверь текст научной статьи на наличие маркеров гостайны, ДСП, технологий двойного назначения, "
        "шифрования или незащищённой интеллектуальной собственности. Ответь в 3-4 коротких пунктах на русском языке.\n\n"
        f"Текст материала:\n{text[:3000]}"
    )
    try:
        req = urllib.request.Request(
            f"{AI_BASE_URL}/chat/completions",
            data=json.dumps({
                "model": AI_MODEL,
                "messages": [{"role": "user", "content": prompt}],
                "temperature": 0.2,
            }).encode("utf-8"),
            headers={"Content-Type": "application/json", "Authorization": "Bearer local"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=25) as r:
            data = json.loads(r.read().decode("utf-8"))
            answer = data["choices"][0]["message"]["content"]
            return {"provider": f"Локальная ИИ ({AI_MODEL})", "summary": answer}
    except Exception:
        keywords = {
            "секрет": "Упоминание закрытых сведений",
            "дсп": "Маркер «Для служебного пользования»",
            "шифр": "Упоминание криптографии / шифрования",
            "двойного назначения": "Возможная продукция двойного назначения (списки ФСТЭК)",
            "патент": "Потенциальный объект интеллектуальной собственности",
        }
        hits = [f"• Найдено «{k}»: {v}" for k, v in keywords.items() if k in text.lower()]
        summary = "\n".join(hits) if hits else "• Потенциально чувствительных маркеров по базовому словарю не обнаружено."
        return {"provider": "Локальный rule-engine (резервный)", "summary": summary}

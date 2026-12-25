import json
import os
import re
import urllib.request

AI_BASE_URL = os.getenv("AI_BASE_URL", "http://host.docker.internal:11434")
AI_MODEL = os.getenv("AI_MODEL", "qwen2.5:1.5b")

RULES = [
    ("Пункт В (Гостайна / ДСП)", ["гостайн", "секретн", "дсп", "для служебного пользования", "закрыт"]),
    ("Пункт Г / Д (Экспортный контроль ФСТЭК)", ["двойного назначения", "фстэк", "шифр", "криптограф", "бпла", "навигац", "радиолокац", "лазер", "токсин", "ядерн"]),
    ("Пункт Е (Объект ИС / Патентование)", ["патент", "ноу-хау", "изобретен", "полезн модель", "программ для эвм", "коммерческ тайн"]),
]

def _tokenize(s: str) -> set[str]:
    return {w for w in re.findall(r"[а-яёa-z0-9]{4,}", s.lower())}

def chat_with_ai(app_context: str, user_message: str, examples: list[str] | None = None) -> dict:
    examples = examples or []
    few_shot = ("\nПодтверждённые эталоны КВЭК:\n" + "\n".join(f"- {e}" for e in examples[-8:])) if examples else ""
    system_prompt = (
        "Ты встроенный ИИ-ассистент Комиссии по экспортному контролю (КВЭК) Университета «Сириус». "
        "Помогай анализировать научные материалы по пунктам А–Ж (гостайна, ДСП, списки ФСТЭК, технологии двойного назначения, ИС). "
        "Отвечай чётко, структурированно и строго на русском языке." + few_shot
    )
    full_user = f"Контекст заявки:\n{app_context[:3500]}\n\nВопрос пользователя: {user_message}"

    try:
        req = urllib.request.Request(
            f"{AI_BASE_URL}/api/chat",
            data=json.dumps({
                "model": AI_MODEL,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": full_user},
                ],
                "stream": False,
                "options": {"temperature": 0.25},
            }).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=120) as r:
            body = json.loads(r.read().decode("utf-8"))
            ans = body["message"]["content"]
            return {"provider": f"🟢 Локальная нейросеть {AI_MODEL}", "reply": ans, "is_real_llm": True}
    except Exception as err:
        low = (app_context + " " + user_message).lower()
        findings = [f"• {lbl}: найдены маркеры ({', '.join(m)})." for lbl, w in RULES if (m := [x for x in w if x in low])]
        t_words = _tokenize(app_context + " " + user_message)
        for ex in examples:
            if len(t_words & _tokenize(ex)) >= 2:
                findings.append(f"• Эталон КВЭК: {ex}")
        if not findings:
            findings.append("• Явных маркеров гостайны, списков ФСТЭК и ИС не найдено (пункты А, Б).")
        findings.append(f"\n(Офлайн-режим: {err}).")
        return {"provider": "🟡 Встроенный офлайн-движок", "reply": "\n".join(findings), "is_real_llm": False}

def analyze_sensitive_fragments(text: str, examples: list[str] | None = None) -> dict:
    res = chat_with_ai(text, "Проведи экспресс-проверку материала по пунктам А–Ж.", examples)
    return {"provider": res["provider"], "summary": res["reply"]}

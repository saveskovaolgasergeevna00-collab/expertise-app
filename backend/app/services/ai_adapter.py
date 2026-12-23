import json
import re
from abc import ABC, abstractmethod

import httpx

from app.core.config import settings


class BaseAIAnalyzer(ABC):
    provider_name: str = "base"

    @abstractmethod
    def analyze(self, text: str) -> list[dict]:
        """Анализирует текст и возвращает список найденных фрагментов."""


class LocalRuleAnalyzer(BaseAIAnalyzer):
    provider_name = "local_rule_engine"

    # Паттерны и пояснения для демонстрационной ИИ-подсветки (не блокирует заявку)
    RULES: list[tuple[str, str, re.Pattern[str], str]] = [
        (
            "state_secret",
            "high",
            re.compile(
                r"(совершенно\s+секретно|особой\s+важности|гриф\s+«?дсп»?|для\s+служебного\s+пользования|секретн\w+\s+сведени\w+|ноу-хау\s+коммерческ)",
                re.IGNORECASE,
            ),
            "Обнаружено упоминание грифа секретности или сведений ограниченного доступа. Требуется проверка экспертом.",
        ),
        (
            "export_control",
            "medium",
            re.compile(
                r"(двойного\s+назначения|фстэк|экспортн\w+\s+контрол\w+|криптографи\w+|шифровани\w+|беспилотн\w+\s+летательн\w+|бпла|лазерн\w+\s+установк\w+|патоген\w+|токсин\w+)",
                re.IGNORECASE,
            ),
            "Упоминание терминов, потенциально относящихся к спискам контролируемых товаров и технологий (проверить по ecguide.ru).",
        ),
        (
            "ip_object",
            "medium",
            re.compile(
                r"(патентн\w+\s+заявк\w+|формул\w+\s+изобретени\w+|полезн\w+\s+модел\w+|промышленн\w+\s+образец|ноу-хау|неопубликованн\w+\s+изобретени\w+)",
                re.IGNORECASE,
            ),
            "Возможный объект интеллектуальной собственности — проверить необходимость предварительной патентной заявки.",
        ),
    ]

    NEGATION_PREFIX = re.compile(
        r"(не\s+содержит|отсутству\w+|no\s+confidential|contains\s+no)",
        re.IGNORECASE,
    )

    def analyze(self, text: str) -> list[dict]:
        if not text.strip():
            return [
                {
                    "category": "clean",
                    "severity": "info",
                    "fragment": "Текст для анализа не извлечен",
                    "reason": "Загрузите текстовый файл (DOCX, PDF или TXT) для запуска автоматической подсветки.",
                    "provider": self.provider_name,
                }
            ]

        sentences = re.split(r"(?<=[.!?])\s+|\n+", text)
        findings: list[dict] = []
        seen_fragments: set[str] = set()

        for sentence in sentences:
            clean_sent = " ".join(sentence.strip().split())
            if len(clean_sent) < 6:
                continue
            if self.NEGATION_PREFIX.search(clean_sent):
                continue

            for category, severity, pattern, reason in self.RULES:
                if pattern.search(clean_sent):
                    snippet = clean_sent[:300]
                    key = f"{category}:{snippet}"
                    if key in seen_fragments:
                        continue
                    seen_fragments.add(key)
                    findings.append(
                        {
                            "category": category,
                            "severity": severity,
                            "fragment": snippet,
                            "reason": reason,
                            "provider": self.provider_name,
                        }
                    )

        if not findings:
            findings.append(
                {
                    "category": "clean",
                    "severity": "info",
                    "fragment": "Подозрительных формулировок не обнаружено",
                    "reason": "Автоматическая проверка не выявила признаков гостайны, контролируемых технологий или незащищенных объектов ИС. Итоговое решение принимает эксперт.",
                    "provider": self.provider_name,
                }
            )

        return findings[:15]


class OpenAICompatibleAnalyzer(BaseAIAnalyzer):
    provider_name = "openai_compatible"

    def analyze(self, text: str) -> list[dict]:
        if not settings.AI_API_BASE_URL or not settings.AI_API_KEY:
            return LocalRuleAnalyzer().analyze(text)

        prompt = (
            "Проанализируй фрагмент научного материала на наличие признаков: "
            "1) государственной/служебной/коммерческой тайны (state_secret), "
            "2) контролируемых товаров и технологий двойного назначения (export_control), "
            "3) неохраняемых объектов ИС (ip_object). "
            "Верни JSON-массив объектов {category, severity, fragment, reason}. "
            "Если рисков нет, верни пустой массив []."
        )
        try:
            resp = httpx.post(
                f"{settings.AI_API_BASE_URL.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {settings.AI_API_KEY}"},
                json={
                    "model": settings.AI_MODEL or "gpt-4o-mini",
                    "messages": [
                        {"role": "system", "content": prompt},
                        {"role": "user", "content": text[:8000]},
                    ],
                    "temperature": 0.1,
                },
                timeout=15.0,
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            items = json.loads(content)
            if isinstance(items, list) and items:
                return [
                    {
                        "category": str(i.get("category", "export_control")),
                        "severity": str(i.get("severity", "medium")),
                        "fragment": str(i.get("fragment", ""))[:300],
                        "reason": str(i.get("reason", "")),
                        "provider": self.provider_name,
                    }
                    for i in items[:15]
                ]
        except Exception:
            return LocalRuleAnalyzer().analyze(text)

        return LocalRuleAnalyzer().analyze(text)


def get_ai_analyzer() -> BaseAIAnalyzer:
    if settings.AI_PROVIDER == "openai_compatible" and settings.AI_API_BASE_URL:
        return OpenAICompatibleAnalyzer()
    return LocalRuleAnalyzer()

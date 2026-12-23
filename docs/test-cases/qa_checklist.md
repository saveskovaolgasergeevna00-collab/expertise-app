# Чек-лист QA-проверки (HACK 2026/27, задача М12)

| Сценарий | Описание проверки | Ожидаемый результат | Покрытие автотестом |
|---|---|---|---|
| **M08** | Подача заявки с пустым `title` | HTTP 400, понятная ошибка | `test_m08_negative_empty_title` |
| **M09 / M19** | Отправка заявки с датой публикации < 15 рабочих дней (`2026-12-28`) | HTTP 400, блокировка отправки | `test_m09_m19_negative_short_deadline` |
| **Иностр. язык** | Отправка EN-материала без русского реферата (`test_article_en.docx` без `test_abstract_ru.docx`) | HTTP 400; после загрузки реферата — успех | `test_foreign_language_requires_ru_abstract` |
| **M11 / M17** | Автор 2 пытается открыть заявку Автора 1; Админ пытается открыть заявки | HTTP 403 | `test_rbac_isolation_and_expert_download_limit` |
| **ТЗ 2.4** | Эксперт скачивает `material` или `abstract_ru` | HTTP 403 (разрешен только `preview`/`inline`) | `test_rbac_isolation_and_expert_download_limit` |
| **M20** | Автомаршрутизация при конфликте интересов (`Ненашев А.С.` в соавторах) + отпуске (`Сазонов А.Э.`) | Исключение обоих, замена на `Рябикова Т.В.` и `Карабельский А.В.` | `test_m20_conflict_of_interest_and_vacation_routing` |
| **Сквозной процесс** | Подача -> Прием -> Комиссия -> 3 мнения А-Ж -> Заключение PDF/DOCX -> Утверждение -> Архив | Все статусы, непустые PDF и DOCX с кириллицей | `test_full_e2e_lifecycle_and_documents` |
| **ИБ: файлы** | Загрузка `.exe` или PDF с поддельными magic bytes | HTTP 400 | `test_infosec_file_validation_and_csrf` |
| **ИБ: CSRF и Аудит** | Изменяющий запрос по cookie без `X-CSRF-Token`; проверка хеш-цепочки аудита | HTTP 403 на CSRF, `chain_valid == True` | `test_infosec_file_validation_and_csrf` |

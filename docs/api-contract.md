# API-контракт системы «Экспертиза-Сириус»

Базовый адрес при локальной разработке: `http://localhost:8000` (в Docker через Nginx: `/api`).
Для изменяющих запросов (`POST`, `PUT`, `PATCH`, `DELETE`) при использовании cookie-сессии требуется заголовок `X-CSRF-Token`, совпадающий со значением cookie `sirius_csrf`.

## Служебные

- `GET /health` → `200 OK` `{ "status": "ok", "db": "ok" }`

## Аутентификация (SSO)

- `GET /auth/demo-accounts` — список активных демо-аккаунтов.
- `POST /auth/sso/login` — тело `{ "login": "author1@sirius.ru" }`. Устанавливает cookies `sirius_session` (`HttpOnly`) и `sirius_csrf`.
- `GET /auth/me` — профиль текущего пользователя.
- `POST /auth/logout` — завершение сессии.

## Заявки и сквозной процесс

- `GET /applications` — список заявок (по роли: автор — свои, секретарь — все отправленные, эксперт/председатель — назначенные, админ — `403`). Поддерживает фильтры: `status`, `route`, `search`, `critical_only`, `archived_only`.
- `POST /applications` — создание заявки автором (`title`, `publication_date`, `material_type`, `coauthors`, `editors`, `publication_place`, `language`, `direction`, `pages_count`, `is_student_work`, `supervisor_name`, `submit`).
- `GET /applications/{id}` — детальная карточка заявки (файлы, комиссия, мнения, ИИ-подсветка).
- `PUT /applications/{id}` — обновление черновика или возвращенной заявки автором.
- `POST /applications/{id}/files` — `multipart/form-data` (`file_kind`: `material | abstract_ru | author_ref_signed`, `file`).
- `POST /applications/{id}/generate-author-ref` — генерация и электронная подпись Авторской справки (PDF + DOCX).
- `POST /applications/{id}/submit` — отправка заявки (проверка обязательных полей, файла материала, русского реферата для иностр. языка и правила >= 15 рабочих дней).
- `POST /applications/{id}/withdraw` — отзыв заявки автором до приема секретарем.
- `GET /applications/{id}/files/{file_id}/preview` — извлеченный текст и URL inline-просмотра.
- `GET /applications/{id}/files/{file_id}/inline` — inline-просмотр PDF (`Content-Disposition: inline`).
- `GET /applications/{id}/files/{file_id}/download` — скачивание файла (для эксперта на `material` и `abstract_ru` возвращается `403`).
- `POST /applications/{id}/accept` — прием и регистрация заявки секретарем.
- `POST /applications/{id}/return` — возврат автору (`{ "reason", "comment" }`).
- `POST /applications/{id}/auto-route` — автоопределение маршрута А/Б, проверка отпусков и конфликта интересов (`{ "apply": true|false, "review_deadline": "YYYY-MM-DD" }`).
- `PUT /applications/{id}/commission` — ручное назначение состава (`{ "expert_ids": [...], "review_deadline": "...", "start_review": true }`, минимум 3, запрет конфликта интересов).
- `POST /applications/{id}/ai-analyze` — запуск ИИ-подсветки текста (рекомендательный характер).
- `POST /applications/{id}/reviews` — сохранение и подписание мнения эксперта (`{ "checkboxes": ["А", "Б"], "motivated_opinion": "...", "decision": "approve" }`).
- `POST /applications/{id}/conclusion` — формирование и регистрация Экспертного заключения (PDF + DOCX).
- `POST /applications/{id}/approve` — утверждение итогового заключения Председателем КВЭК.
- `POST /applications/{id}/archive` — передача в архив.
- `GET /applications/export/csv` — экспорт реестра утвержденных/архивных заявок в CSV.

## Администрирование и справочники

- `GET /directories` — справочники направлений, видов материалов, причин возврата и формулировок А–Ж.
- `GET /admin/users`, `POST /admin/users`, `PATCH /admin/users/{id}` — управление пользователями и ролями.
- `GET /admin/experts`, `PATCH /admin/experts/{user_id}` — реестр экспертов, статусы (отпуск/доступен), замещающие и нагрузка.
- `POST /admin/directories`, `PATCH /admin/directories/{id}`, `DELETE /admin/directories/{id}` — управление справочниками.
- `GET /admin/audit`, `GET /admin/audit/export` — журнал аудита с проверкой целостности SHA-256 хеш-цепочки.

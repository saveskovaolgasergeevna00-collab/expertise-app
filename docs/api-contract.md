# API-контракт системы «Экспертиза-Сириус»

Базовый адрес при локальной разработке: `http://localhost:8000` (в Docker через Nginx: `/api`).
Для изменяющих запросов (`POST`, `PUT`, `PATCH`, `DELETE`) при использовании cookie-сессии требуется заголовок `X-CSRF-Token`, совпадающий со значением cookie `sirius_csrf`.

## Служебные

- `GET /health` → `200 OK` `{ "status": "ok", "db": "ok" }`

## Аутентификация, регистрация и личный кабинет

- `GET /auth/demo-accounts` — список активных демо-аккаунтов.
- `POST /auth/login` — вход по `{ "login", "password" }`. Устанавливает `sirius_session` (`HttpOnly`) и `sirius_csrf`.
- `POST /auth/register` — самостоятельная регистрация автора `{ "login", "password", "full_name", "department", "position", "is_student", "supervisor_name" }` (роль всегда `author`).
- `GET /auth/me` — профиль текущего пользователя.
- `PATCH /auth/profile` — редактирование профиля в Личном кабинете (`full_name`, `position`, `department`, `is_student`, `supervisor_name`, для эксперта — `expert_status`).
- `POST /auth/change-password` — смена пароля `{ "current_password", "new_password" }`.
- `POST /auth/logout` — завершение сессии.

## Заявки и сквозной процесс

- `GET /applications` — список заявок (автор — свои, секретарь — все отправленные, эксперт/председатель — назначенные, админ — `403`).
- `POST /applications` — создание заявки автором.
- `GET /applications/{id}` — детальная карточка заявки.
- `PUT /applications/{id}` — редактирование черновика или возвращенной заявки автором.
- `POST /applications/{id}/files` — `multipart/form-data` (`file_kind`: `material | abstract_ru | author_ref_signed`, `file`).
- `POST /applications/{id}/generate-author-ref` — генерация и электронная подпись Авторской справки (PDF + DOCX).
- `POST /applications/{id}/submit` — отправка заявки (проверка обязательных полей, файла материала, русского реферата для иностр. языка и правила >= 15 рабочих дней).
- `POST /applications/{id}/withdraw` — отзыв заявки автором до приема секретарем.
- `GET /applications/{id}/files/{file_id}/preview` — извлеченный текст и URL inline-просмотра.
- `GET /applications/{id}/files/{file_id}/inline` — inline-просмотр PDF (`Content-Disposition: inline`).
- `GET /applications/{id}/files/{file_id}/download` — скачивание файла (для эксперта на `material` и `abstract_ru` возвращается `403`).
- `POST /applications/{id}/accept` — прием и регистрация заявки секретарем.
- `POST /applications/{id}/return` — возврат автору (`{ "reason", "comment" }`).
- `PATCH /applications/{id}/direction` — определение направления секретарем с пересчетом маршрута А/Б.
- `POST /applications/{id}/auto-route` — автоопределение маршрута А/Б, проверка отпусков и конфликта интересов.
- `PUT /applications/{id}/commission` — ручное назначение состава (минимум 3, запрет конфликта интересов).
- `POST /applications/{id}/reviews` — сохранение и подписание мнения эксперта (`{ "checkboxes": ["А", "Б"], "motivated_opinion": "...", "decision": "approve" }`).
- `POST /applications/{id}/conclusion` — формирование и регистрация Экспертного заключения (PDF + DOCX).
- `POST /applications/{id}/approve` — утверждение итогового заключения Председателем КВЭК.
- `POST /applications/{id}/archive` — передача в архив.
- `GET /applications/export/csv` — экспорт реестра утвержденных/архивных заявок в CSV.

## Администрирование и справочники

- `GET /directories` — справочники направлений, видов материалов, причин возврата, формулировок А–Ж, состава комиссии и шаблонов документов.
- `GET /admin/users`, `POST /admin/users`, `PATCH /admin/users/{id}` — управление пользователями и ролями (с защитой от самоблокировки).
- `GET /admin/experts`, `PATCH /admin/experts/{user_id}` — реестр экспертов, статусы, замещающие и нагрузка.
- `POST /admin/directories`, `PATCH /admin/directories/{id}`, `DELETE /admin/directories/{id}` — управление справочниками.
- `GET /admin/audit`, `GET /admin/audit/export` — журнал аудита с проверкой целостности SHA-256 хеш-цепочки.

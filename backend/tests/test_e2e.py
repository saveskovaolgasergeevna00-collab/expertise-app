from datetime import date, timedelta
import io
import os
import tempfile

# Изолируем БД и загрузки до импорта приложения
_TMP_DIR = tempfile.mkdtemp(prefix="ekspertiza_test_")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DIR}/test.db"
os.environ["UPLOAD_DIR"] = f"{_TMP_DIR}/uploads"
os.environ["SECRET_KEY"] = "test-secret-key-for-pytest-only-1234567890"
os.environ["COOKIE_SECURE"] = "false"
os.environ["DEMO_MODE"] = "true"
os.environ["APP_ENV"] = "test"

from docx import Document  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from pypdf import PdfReader  # noqa: E402
import pytest  # noqa: E402

from app.main import app  # noqa: E402
from app.services.routing import add_working_days  # noqa: E402

DEMO_PASS = "Sirius2026!"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _login(client: TestClient, login: str, password: str = DEMO_PASS) -> str:
    resp = client.post("/auth/login", json={"login": login, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["csrf_token"]


def _make_docx_bytes(text: str) -> bytes:
    doc = Document()
    doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_health_and_demo_accounts(client: TestClient):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    accounts = client.get("/auth/demo-accounts")
    assert accounts.status_code == 200
    logins = {a["login"] for a in accounts.json()}
    assert {"author1@sirius.ru", "author2@sirius.ru", "secretary@sirius.ru", "chair@sirius.ru", "admin@sirius.ru"} <= logins


def test_auth_login_register_and_personal_cabinet(client: TestClient):
    # Неверный пароль -> 401
    bad = client.post("/auth/login", json={"login": "author1@sirius.ru", "password": "wrong-password"})
    assert bad.status_code == 401

    # Регистрация с неполным ФИО (2 слова или инициалы) -> 400
    for short_name in ("Иванов Иван", "Иванов И. И."):
        short_reg = client.post(
            "/auth/register",
            json={"login": "shortfio@sirius.ru", "password": "MyPassword123!", "full_name": short_name},
        )
        assert short_reg.status_code == 400

    # Регистрация нового автора с коротким паролем -> 400
    bad_reg = client.post(
        "/auth/register",
        json={"login": "newuser@sirius.ru", "password": "123", "full_name": "Новый Автор Тестовый"},
    )
    assert bad_reg.status_code == 400

    # Успешная регистрация -> 200, роль всегда author
    reg = client.post(
        "/auth/register",
        json={
            "login": "newuser@sirius.ru",
            "password": "MyPassword123!",
            "full_name": "Новый Автор Тестовый",
            "department": "НЦ ИТ",
            "position": "Аспирант",
            "is_student": True,
            "supervisor_name": "Петров П.П.",
        },
    )
    assert reg.status_code == 200, reg.text
    assert reg.json()["user"]["role"] == "author"
    csrf = reg.json()["csrf_token"]

    # Повторная регистрация тем же логином -> 409
    dup = client.post(
        "/auth/register",
        json={"login": "newuser@sirius.ru", "password": "MyPassword123!", "full_name": "Дубликат Автор Тестовый"},
    )
    assert dup.status_code == 409

    # Личный кабинет: обновление профиля
    prof = client.patch(
        "/auth/profile",
        headers={"X-CSRF-Token": csrf},
        json={"full_name": "Новый Автор Обновленный", "department": "НЦ ИТ и ИИ"},
    )
    assert prof.status_code == 200
    assert prof.json()["full_name"] == "Новый Автор Обновленный"

    # Личный кабинет: смена пароля на такой же -> 400
    same_pwd = client.post(
        "/auth/change-password",
        headers={"X-CSRF-Token": csrf},
        json={"current_password": "MyPassword123!", "new_password": "MyPassword123!"},
    )
    assert same_pwd.status_code == 400

    # Личный кабинет: смена пароля
    chg = client.post(
        "/auth/change-password",
        headers={"X-CSRF-Token": csrf},
        json={"current_password": "MyPassword123!", "new_password": "NewPassword456!"},
    )
    assert chg.status_code == 200

    # Вход со старым паролем больше не работает, с новым — работает
    assert client.post("/auth/login", json={"login": "newuser@sirius.ru", "password": "MyPassword123!"}).status_code == 401
    assert client.post("/auth/login", json={"login": "newuser@sirius.ru", "password": "NewPassword456!"}).status_code == 200


def test_m08_negative_empty_title(client: TestClient):
    csrf = _login(client, "author1@sirius.ru")
    r = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf},
        json={
            "title": "   ",
            "publication_date": "2027-02-15",
            "direction": "Прочие направления",
        },
    )
    assert r.status_code == 400


def test_m09_m19_negative_short_deadline(client: TestClient):
    csrf = _login(client, "author1@sirius.ru")
    short_date = (date.today() + timedelta(days=3)).isoformat()
    create_r = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf},
        json={
            "title": "Статья с нарушением правила 15 рабочих дней",
            "publication_date": short_date,
            "direction": "Прочие направления",
        },
    )
    assert create_r.status_code == 200
    app_id = create_r.json()["id"]

    up_r = client.post(
        f"/applications/{app_id}/files",
        headers={"X-CSRF-Token": csrf},
        data={"file_kind": "material"},
        files={"file": ("test.docx", _make_docx_bytes("Тестовый текст."), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert up_r.status_code == 200

    sub_r = client.post(f"/applications/{app_id}/submit", headers={"X-CSRF-Token": csrf})
    assert sub_r.status_code == 400
    assert "15 рабочих дней" in sub_r.json()["detail"]


def test_foreign_language_requires_ru_abstract(client: TestClient):
    csrf = _login(client, "author1@sirius.ru")
    valid_date = add_working_days(date.today(), 20).isoformat()
    create_r = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf},
        json={
            "title": "Test Model of Plant Growth",
            "title_ru": "Тестовая модель роста растений",
            "publication_date": valid_date,
            "language": "en",
            "direction": "Биотехнологии",
        },
    )
    assert create_r.status_code == 200
    app_id = create_r.json()["id"]

    client.post(
        f"/applications/{app_id}/files",
        headers={"X-CSRF-Token": csrf},
        data={"file_kind": "material"},
        files={"file": ("en.docx", _make_docx_bytes("English synthetic text."), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )

    fail_sub = client.post(f"/applications/{app_id}/submit", headers={"X-CSRF-Token": csrf})
    assert fail_sub.status_code == 400
    assert "на русском языке" in fail_sub.json()["detail"]

    client.post(
        f"/applications/{app_id}/files",
        headers={"X-CSRF-Token": csrf},
        data={"file_kind": "abstract_ru"},
        files={"file": ("ru.docx", _make_docx_bytes("Реферат на русском языке."), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    # Без подписанной авторской справки отправка блокируется (I-009)
    no_ref = client.post(f"/applications/{app_id}/submit", headers={"X-CSRF-Token": csrf})
    assert no_ref.status_code == 400
    assert "авторск" in no_ref.json()["detail"].lower()

    assert client.post(f"/applications/{app_id}/generate-author-ref", headers={"X-CSRF-Token": csrf}).status_code == 200
    ok_sub = client.post(f"/applications/{app_id}/submit", headers={"X-CSRF-Token": csrf})
    assert ok_sub.status_code == 200
    assert ok_sub.json()["status"] == "pending"


def test_m20_conflict_of_interest_and_vacation_routing(client: TestClient):
    csrf = _login(client, "secretary@sirius.ru")
    apps = client.get("/applications").json()
    m20 = next(a for a in apps if "конфликтом интересов" in a["title"])

    # Секретарь может сменить направление и обратно
    dir_r = client.patch(
        f"/applications/{m20['id']}/direction",
        headers={"X-CSRF-Token": csrf},
        json={"direction": "Математическая робототехника"},
    )
    assert dir_r.status_code == 200
    assert dir_r.json()["route"] == "A"

    route_r = client.post(
        f"/applications/{m20['id']}/auto-route",
        headers={"X-CSRF-Token": csrf},
        json={"apply": True},
    )
    assert route_r.status_code == 200, route_r.text
    members = route_r.json()["application"]["commission"]
    names = {m["expert_name"] for m in members}
    assert "Ненашев Анатолий Сергеевич" not in names
    assert "Сазонов Алексей Эдуардович" not in names
    assert {
        "Денисенко Наталья Дмитриевна",
        "Карабельский Александр Владимирович",
        "Рябикова Татьяна Владимировна",
    } <= names

    # Пробуем принудительно добавить Ненашева -> ожидаем 400
    _login(client, "admin@sirius.ru")
    all_users = client.get("/admin/users").json()
    nenashev_id = next(u["id"] for u in all_users if u["login"] == "expert_rob@sirius.ru")
    chair_id = next(u["id"] for u in all_users if u["login"] == "chair@sirius.ru")
    kara_id = next(u["id"] for u in all_users if u["login"] == "expert_karabelskiy@sirius.ru")

    csrf_sec = _login(client, "secretary@sirius.ru")
    bad_comm = client.put(
        f"/applications/{m20['id']}/commission",
        headers={"X-CSRF-Token": csrf_sec},
        json={"expert_ids": [chair_id, kara_id, nenashev_id]},
    )
    assert bad_comm.status_code == 400


def test_rbac_isolation_admin_self_lockout_and_no_ai(client: TestClient):
    _login(client, "author2@sirius.ru")
    a2_apps = client.get("/applications").json()
    a2_id = a2_apps[0]["id"]

    _login(client, "author1@sirius.ru")
    a1_apps = client.get("/applications").json()
    a1_id = a1_apps[0]["id"]
    assert client.get(f"/applications/{a2_id}").status_code == 403

    # Admin не имеет доступа к заявкам и не может заблокировать сам себя
    csrf_adm = _login(client, "admin@sirius.ru")
    assert client.get("/applications").status_code == 403
    assert client.get(f"/applications/{a1_id}").status_code == 403
    me_adm = client.get("/auth/me").json()
    self_block = client.patch(
        f"/admin/users/{me_adm['id']}",
        headers={"X-CSRF-Token": csrf_adm},
        json={"is_active": False},
    )
    assert self_block.status_code == 400

    # Эксперт может просматривать материал в браузере, но не скачивать (403); ИИ-эндпоинт удален
    csrf_exp = _login(client, "expert_rob@sirius.ru")
    exp_apps = client.get("/applications").json()
    assert len(exp_apps) >= 1
    assigned_id = exp_apps[0]["id"]
    detail = client.get(f"/applications/{assigned_id}").json()
    assert "ai_highlights" not in detail
    assert client.post(f"/applications/{assigned_id}/ai-analyze", headers={"X-CSRF-Token": csrf_exp}).status_code in (404, 405)

    mat_file = next((f for f in detail["files"] if f["file_kind"] == "material"), None)
    assert mat_file is not None
    assert client.get(f"/applications/{assigned_id}/files/{mat_file['id']}/preview").status_code == 200
    assert client.get(f"/applications/{assigned_id}/files/{mat_file['id']}/download").status_code == 403


def test_full_e2e_lifecycle_and_documents(client: TestClient):
    csrf_a = _login(client, "author1@sirius.ru")
    pub_date = add_working_days(date.today(), 25).isoformat()
    create_r = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "title": "Сквозная тестовая статья по робототехнике",
            "publication_place": "Журнал «Сириус-Тест»",
            "publication_date": pub_date,
            "direction": "Математическая робототехника",
            "pages_count": 4,
            "is_student_work": True,
            "supervisor_name": "Петров П.П.",
        },
    )
    assert create_r.status_code == 200
    app_id = create_r.json()["id"]

    client.post(
        f"/applications/{app_id}/files",
        headers={"X-CSRF-Token": csrf_a},
        data={"file_kind": "material"},
        files={"file": ("art.docx", _make_docx_bytes("Учебная статья о планировании траекторий роботов."), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    ref_r = client.post(f"/applications/{app_id}/generate-author-ref", headers={"X-CSRF-Token": csrf_a})
    assert ref_r.status_code == 200
    sub_r = client.post(f"/applications/{app_id}/submit", headers={"X-CSRF-Token": csrf_a})
    assert sub_r.json()["status"] == "pending"

    csrf_s = _login(client, "secretary@sirius.ru")
    assert client.post(f"/applications/{app_id}/accept", headers={"X-CSRF-Token": csrf_s}).json()["status"] == "accepted"
    routed = client.post(
        f"/applications/{app_id}/auto-route",
        headers={"X-CSRF-Token": csrf_s},
        json={"apply": True},
    ).json()["application"]
    assert routed["status"] == "in_review"
    assert len(routed["commission"]) == 3

    # До оценки: у эксперта my_reviewed == False, все 3 эксперта ещё не подтвердили
    _login(client, "expert_rob@sirius.ru")
    exp_list_before = client.get("/applications").json()
    target_before = next(a for a in exp_list_before if a["id"] == app_id)
    assert target_before["my_reviewed"] is False
    assert len(target_before["expert_statuses"]) == 3
    assert all(not s["reviewed"] for s in target_before["expert_statuses"])

    for idx, exp_login in enumerate(["expert_rob@sirius.ru", "expert_karabelskiy@sirius.ru", "chair@sirius.ru"]):
        csrf_e = _login(client, exp_login)
        rev_r = client.post(
            f"/applications/{app_id}/reviews",
            headers={"X-CSRF-Token": csrf_e},
            json={"checkboxes": ["А", "Б"], "motivated_opinion": "Ограничений нет.", "decision": "approve"},
        )
        assert rev_r.status_code == 200
        if idx == 0:
            # После оценки первым экспертом у него my_reviewed == True, у остальных — False
            exp1_list = client.get("/applications").json()
            target_after1 = next(a for a in exp1_list if a["id"] == app_id)
            assert target_after1["my_reviewed"] is True
            assert sum(1 for s in target_after1["expert_statuses"] if s["reviewed"]) == 1
            assert any(s["reviewed"] and s["decision"] == "approve" for s in target_after1["expert_statuses"])

            _login(client, "expert_karabelskiy@sirius.ru")
            exp2_list = client.get("/applications").json()
            target_for_exp2 = next(a for a in exp2_list if a["id"] == app_id)
            assert target_for_exp2["my_reviewed"] is False

    csrf_s = _login(client, "secretary@sirius.ru")
    conc_r = client.post(f"/applications/{app_id}/conclusion", headers={"X-CSRF-Token": csrf_s})
    assert conc_r.status_code == 200
    assert conc_r.json()["status"] == "on_signing"

    csrf_c = _login(client, "chair@sirius.ru")
    appr_r = client.post(f"/applications/{app_id}/approve", headers={"X-CSRF-Token": csrf_c})
    assert appr_r.status_code == 200
    assert appr_r.json()["status"] == "approved"

    pdf_file = [f for f in appr_r.json()["files"] if f["file_kind"] == "conclusion_pdf"][-1]
    _login(client, "author1@sirius.ru")
    dl = client.get(f"/applications/{app_id}/files/{pdf_file['id']}/download")
    assert dl.status_code == 200
    reader = PdfReader(io.BytesIO(dl.content))
    pdf_text = "\n".join(p.extract_text() or "" for p in reader.pages)
    assert "ЭКСПЕРТНОЕ ЗАКЛЮЧЕНИЕ" in pdf_text
    assert "Сквозная тестовая статья" in pdf_text

    # Предпросмотр заключения возвращает извлеченный текст
    prev = client.get(f"/applications/{app_id}/files/{pdf_file['id']}/preview").json()
    assert "ЭКСПЕРТНОЕ ЗАКЛЮЧЕНИЕ" in prev["extracted_text"]

    csrf_s = _login(client, "secretary@sirius.ru")
    arch_r = client.post(f"/applications/{app_id}/archive", headers={"X-CSRF-Token": csrf_s})
    assert arch_r.status_code == 200
    assert arch_r.json()["status"] == "archived"


def test_infosec_file_validation_and_csrf(client: TestClient):
    csrf = _login(client, "author1@sirius.ru")
    draft = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf},
        json={"title": "Проверка ИБ", "publication_date": "2027-03-01"},
    ).json()

    no_csrf = client.post(f"/applications/{draft['id']}/withdraw")
    assert no_csrf.status_code == 403

    bad_ext = client.post(
        f"/applications/{draft['id']}/files",
        headers={"X-CSRF-Token": csrf},
        data={"file_kind": "material"},
        files={"file": ("malware.exe", b"MZ\x90\x00", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    bad_magic = client.post(
        f"/applications/{draft['id']}/files",
        headers={"X-CSRF-Token": csrf},
        data={"file_kind": "material"},
        files={"file": ("fake.pdf", b"not-a-pdf-content", "application/pdf")},
    )
    assert bad_magic.status_code == 400

    _login(client, "admin@sirius.ru")
    audit = client.get("/admin/audit").json()
    assert audit["chain_valid"] is True
    assert len(audit["items"]) > 0


def test_dual_roles_self_review_block_sick_leave_and_naming(client: TestClient):
    _login(client, "admin@sirius.ru")
    users = client.get("/admin/users").json()
    nenashev = next(u for u in users if u["login"] == "expert_rob@sirius.ru")

    # 1. Эксперт Ненашев подает СОБСТВЕННУЮ статью как автор (без доп. ролей, с осмысленным именем файла)
    csrf_exp = _login(client, "expert_rob@sirius.ru")
    pub_date = add_working_days(date.today(), 22).isoformat()
    create_r = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf_exp},
        json={
            "title": "Собственная статья эксперта по робототехнике",
            "publication_place": "Конференция Сириус",
            "publication_date": pub_date,
            "direction": "Математическая робототехника",
            "pages_count": 3,
        },
    )
    assert create_r.status_code == 200, create_r.text
    own_app_id = create_r.json()["id"]

    up_r = client.post(
        f"/applications/{own_app_id}/files",
        headers={"X-CSRF-Token": csrf_exp},
        data={"file_kind": "material", "auto_rename": "true"},
        files={
            "file": (
                "draft_final_123.docx",
                _make_docx_bytes("Статья самого эксперта."),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert up_r.status_code == 200
    assert "Материал_Ненашев_v1.docx" in up_r.json()["original_filename"]

    assert client.post(f"/applications/{own_app_id}/generate-author-ref", headers={"X-CSRF-Token": csrf_exp}).status_code == 200
    assert client.post(f"/applications/{own_app_id}/submit", headers={"X-CSRF-Token": csrf_exp}).status_code == 200

    # Эксперт видит свою заявку через scope=mine
    mine = client.get("/applications?scope=mine").json()
    assert any(a["id"] == own_app_id for a in mine)

    # Попытка самоэкспертизы напрямую -> 403
    self_rev = client.post(
        f"/applications/{own_app_id}/reviews",
        headers={"X-CSRF-Token": csrf_exp},
        json={"checkboxes": ["А", "Б"], "motivated_opinion": "Одобряю себе", "decision": "approve"},
    )
    assert self_rev.status_code == 403

    # 3. Больничный (sick_leave) учитывается в автомаршрутизации
    csrf_kar = _login(client, "expert_karabelskiy@sirius.ru")
    assert client.patch("/auth/profile", headers={"X-CSRF-Token": csrf_kar}, json={"expert_status": "sick_leave"}).status_code == 200

    # 4. Секретарь запускает автоподбор: автор-эксперт Ненашев автоматически исключен по user_id
    csrf_sec = _login(client, "secretary@sirius.ru")
    assert client.post(f"/applications/{own_app_id}/accept", headers={"X-CSRF-Token": csrf_sec}).status_code == 200
    route_r = client.post(
        f"/applications/{own_app_id}/auto-route",
        headers={"X-CSRF-Token": csrf_sec},
        json={"apply": True},
    )
    assert route_r.status_code == 200, route_r.text
    member_ids = {m["expert_id"] for m in route_r.json()["application"]["commission"]}
    assert nenashev["id"] not in member_ids

    # 5. Проверяем, что в составе комиссии передаются полные ФИО и email
    comm = route_r.json()["application"]["commission"]
    assert all(m.get("expert_login") for m in comm)
    assert any(m["expert_name"] == "Денисенко Наталья Дмитриевна" for m in comm)

    # Возвращаем Карабельскому статус available
    csrf_kar = _login(client, "expert_karabelskiy@sirius.ru")
    client.patch("/auth/profile", headers={"X-CSRF-Token": csrf_kar}, json={"expert_status": "available"})


def test_security_hardening_and_admin_user_lifecycle(client: TestClient):
    # I-005: /auth/demo-accounts не выдает новых зарегистрированных пользователей из БД
    demo_logins = {a["login"] for a in client.get("/auth/demo-accounts").json()}
    assert "newuser@sirius.ru" not in demo_logins

    # I-007: /auth/login не отдает access_token в JSON, а logout отзывает старую cookie
    login_r = client.post("/auth/login", json={"login": "author1@sirius.ru", "password": DEMO_PASS})
    assert login_r.status_code == 200
    assert "access_token" not in login_r.json()
    csrf_a = login_r.json()["csrf_token"]
    old_session = client.cookies.get("sirius_session")
    assert old_session

    assert client.post("/auth/logout", headers={"X-CSRF-Token": csrf_a}).status_code == 200
    stale_r = client.get("/auth/me", cookies={"sirius_session": old_session})
    assert stale_r.status_code == 401

    # I-004: нельзя запускать автоподбор на непринятую (pending) заявку
    csrf_a = _login(client, "author1@sirius.ru")
    pub_date = add_working_days(date.today(), 22).isoformat()
    app_id = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf_a},
        json={"title": "Тест стадий", "publication_date": pub_date},
    ).json()["id"]
    client.post(
        f"/applications/{app_id}/files",
        headers={"X-CSRF-Token": csrf_a},
        data={"file_kind": "material"},
        files={"file": ("doc.docx", _make_docx_bytes("Текст."), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    client.post(f"/applications/{app_id}/generate-author-ref", headers={"X-CSRF-Token": csrf_a})
    client.post(f"/applications/{app_id}/submit", headers={"X-CSRF-Token": csrf_a})

    csrf_sec = _login(client, "secretary@sirius.ru")
    early_route = client.post(
        f"/applications/{app_id}/auto-route",
        headers={"X-CSRF-Token": csrf_sec},
        json={"apply": True},
    )
    assert early_route.status_code == 400

    # I-018: Cache-Control: no-store на выгрузках
    csv_r = client.get("/applications/export/csv")
    assert csv_r.status_code == 200
    assert "no-store" in csv_r.headers.get("cache-control", "")

    # Фильтр по роли и удаление учетной записи администратором
    csrf_adm = _login(client, "admin@sirius.ru")
    experts_only = client.get("/admin/users?role=expert").json()
    assert len(experts_only) > 0 and all(u["role"] == "expert" for u in experts_only)

    # Нельзя удалить себя или пользователя с заявками
    me_adm = client.get("/auth/me").json()
    assert client.delete(f"/admin/users/{me_adm['id']}", headers={"X-CSRF-Token": csrf_adm}).status_code == 400
    a1 = next(u for u in client.get("/admin/users?role=author").json() if u["login"] == "author1@sirius.ru")
    assert client.delete(f"/admin/users/{a1['id']}", headers={"X-CSRF-Token": csrf_adm}).status_code == 400

    # Можно создать и удалить неиспользуемую учетку
    created = client.post(
        "/admin/users",
        headers={"X-CSRF-Token": csrf_adm},
        json={
            "login": "temp_user@sirius.ru",
            "password": "TempPassword123!",
            "full_name": "Временный Пользователь Тест",
            "role": "author",
        },
    )
    assert created.status_code == 200
    temp_id = created.json()["id"]
    assert client.delete(f"/admin/users/{temp_id}", headers={"X-CSRF-Token": csrf_adm}).status_code == 200

    # I-014: в журнале аудита нет исходных имен файлов
    audit_items = client.get("/admin/audit").json()["items"]
    for item in audit_items:
        assert "filename" not in item["details"]
        assert "source_filename" not in item["details"]


def test_workload_aware_auto_selection(client: TestClient):
    """Автоподбор балансирует нагрузку, выбирая менее загруженного замещающего эксперта."""
    _login(client, "admin@sirius.ru")
    all_users = client.get("/admin/users").json()
    chair_id = next(u["id"] for u in all_users if u["login"] == "chair@sirius.ru")
    koroleva_id = next(u["id"] for u in all_users if u["login"] == "expert_koroleva@sirius.ru")
    kara_id = next(u["id"] for u in all_users if u["login"] == "expert_karabelskiy@sirius.ru")

    # Создаём 2 активные заявки на экспертизе с участием Королёвой А.П. (без Синюхина А.Б.)
    csrf_a = _login(client, "author2@sirius.ru")
    pub_date = add_working_days(date.today(), 28).isoformat()
    for idx in range(2):
        cr = client.post(
            "/applications",
            headers={"X-CSRF-Token": csrf_a},
            json={
                "title": f"Нагрузочная заявка {idx + 1}",
                "publication_place": "Конференция Сириус",
                "publication_date": pub_date,
                "direction": "Биотехнологии",
                "pages_count": 3,
            },
        )
        assert cr.status_code == 200
        aid = cr.json()["id"]
        client.post(
            f"/applications/{aid}/files",
            headers={"X-CSRF-Token": csrf_a},
            data={"file_kind": "material"},
            files={"file": (f"load{idx}.docx", _make_docx_bytes("Текст."), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
        )
        assert client.post(f"/applications/{aid}/generate-author-ref", headers={"X-CSRF-Token": csrf_a}).status_code == 200
        assert client.post(f"/applications/{aid}/submit", headers={"X-CSRF-Token": csrf_a}).status_code == 200
        csrf_s = _login(client, "secretary@sirius.ru")
        assert client.post(f"/applications/{aid}/accept", headers={"X-CSRF-Token": csrf_s}).status_code == 200
        assert client.put(
            f"/applications/{aid}/commission",
            headers={"X-CSRF-Token": csrf_s},
            json={"expert_ids": [chair_id, koroleva_id, kara_id]},
        ).status_code == 200
        csrf_a = _login(client, "author2@sirius.ru")

    # Новая заявка по маршруту Б: автоподбор должен заменить перегруженную Королёву на Синюхина
    cr_target = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "title": "Заявка для проверки балансировки нагрузки",
            "publication_place": "Журнал Сириус",
            "publication_date": pub_date,
            "direction": "Биотехнологии",
            "pages_count": 3,
        },
    )
    target_id = cr_target.json()["id"]
    client.post(
        f"/applications/{target_id}/files",
        headers={"X-CSRF-Token": csrf_a},
        data={"file_kind": "material"},
        files={"file": ("target.docx", _make_docx_bytes("Текст."), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert client.post(f"/applications/{target_id}/generate-author-ref", headers={"X-CSRF-Token": csrf_a}).status_code == 200
    assert client.post(f"/applications/{target_id}/submit", headers={"X-CSRF-Token": csrf_a}).status_code == 200

    csrf_s = _login(client, "secretary@sirius.ru")
    assert client.post(f"/applications/{target_id}/accept", headers={"X-CSRF-Token": csrf_s}).status_code == 200
    preview = client.post(
        f"/applications/{target_id}/auto-route",
        headers={"X-CSRF-Token": csrf_s},
        json={"apply": False},
    )
    assert preview.status_code == 200, preview.text
    suggestion = preview.json()["suggestion"]
    selected_names = {m["full_name"] for m in suggestion["members"]}
    assert "Синюхин Андрей Борисович" in selected_names
    assert "Королёва Анастасия Павловна" not in selected_names
    assert any("Балансировка нагрузки" in note for note in suggestion["notes"])


def test_audit_fixes_self_approve_xml_freshness_ratelimit_doc_and_profile(client: TestClient):
    """Регрессионные тесты по итогам аудита безопасности:
    - запрет самоутверждения Председателем своей заявки;
    - XML-экранирование в ReportLab PDF;
    - аннулирование авторской справки при правке заявки или загрузке нового файла;
    - невозможность обхода rate limit через X-Real-IP: testclient;
    - проверка OLE2-сигнатуры .doc и полного ФИО в профиле.
    """
    # 1. Профиль отклоняет неполное ФИО
    csrf_a = _login(client, "author1@sirius.ru")
    bad_prof = client.patch(
        "/auth/profile",
        headers={"X-CSRF-Token": csrf_a},
        json={"full_name": "Соколов Иван"},
    )
    assert bad_prof.status_code == 400

    # 2. Поддельный .doc без OLE2-сигнатуры отклоняется
    pub_date = add_working_days(date.today(), 30).isoformat()
    cr = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "title": "Тест R&D <безопасности> & x < y",
            "publication_place": "Издание <Сириус & Ко>",
            "publication_date": pub_date,
            "direction": "Биотехнологии",
            "pages_count": 2,
            "is_student_work": True,
            "supervisor_name": "Петров П.П.",
        },
    )
    assert cr.status_code == 200
    app_id = cr.json()["id"]

    bad_doc = client.post(
        f"/applications/{app_id}/files",
        headers={"X-CSRF-Token": csrf_a},
        data={"file_kind": "material"},
        files={"file": ("fake.doc", b"NOT_AN_OLE2_FILE", "application/msword")},
    )
    assert bad_doc.status_code == 400

    # 3. Загрузка корректного DOCX со спецсимволами XML и генерация PDF-справки (не падает на < и &)
    assert (
        client.post(
            f"/applications/{app_id}/files",
            headers={"X-CSRF-Token": csrf_a},
            data={"file_kind": "material"},
            files={
                "file": (
                    "xml_test.docx",
                    _make_docx_bytes("Текст."),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        ).status_code
        == 200
    )
    ref_ok = client.post(f"/applications/{app_id}/generate-author-ref", headers={"X-CSRF-Token": csrf_a})
    assert ref_ok.status_code == 200
    pdf_ref = next(f for f in ref_ok.json()["files"] if f["file_kind"] == "author_ref_pdf")
    dl_ref = client.get(f"/applications/{app_id}/files/{pdf_ref['id']}/download")
    assert dl_ref.status_code == 200
    assert len(PdfReader(io.BytesIO(dl_ref.content)).pages) >= 1

    # 4. После изменения метаданных старая справка аннулируется -> submit 400 до переподписания
    upd = client.put(
        f"/applications/{app_id}",
        headers={"X-CSRF-Token": csrf_a},
        json={"title": "Обновлённый заголовок R&D & <XML>"},
    )
    assert upd.status_code == 200
    stale_sub = client.post(f"/applications/{app_id}/submit", headers={"X-CSRF-Token": csrf_a})
    assert stale_sub.status_code == 400
    assert "справк" in stale_sub.json()["detail"].lower()

    assert client.post(f"/applications/{app_id}/generate-author-ref", headers={"X-CSRF-Token": csrf_a}).status_code == 200

    # 5. Загрузка новой версии материала после справки также аннулирует справку
    assert (
        client.post(
            f"/applications/{app_id}/files",
            headers={"X-CSRF-Token": csrf_a},
            data={"file_kind": "material"},
            files={
                "file": (
                    "xml_test_v2.docx",
                    _make_docx_bytes("Обновлённый текст."),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        ).status_code
        == 200
    )
    stale_sub2 = client.post(f"/applications/{app_id}/submit", headers={"X-CSRF-Token": csrf_a})
    assert stale_sub2.status_code == 400

    # 6. Самоутверждение Председателем своей заявки запрещено (403)
    csrf_adm = _login(client, "admin@sirius.ru")
    chair2_resp = client.post(
        "/admin/users",
        headers={"X-CSRF-Token": csrf_adm},
        json={
            "login": "chair2_test@sirius.ru",
            "password": "Chair2Password123!",
            "full_name": "Иванов Сергей Петрович",
            "role": "chair",
            "department": "КВЭК",
            "position": "Заместитель председателя КВЭК",
        },
    )
    assert chair2_resp.status_code == 200
    chair2_id = chair2_resp.json()["id"]

    csrf_c = _login(client, "chair@sirius.ru")
    own_chair = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf_c},
        json={
            "title": "Собственная статья Председателя",
            "publication_place": "Журнал Сириус",
            "publication_date": pub_date,
            "direction": "Биотехнологии",
            "pages_count": 3,
        },
    )
    assert own_chair.status_code == 200
    chair_app_id = own_chair.json()["id"]
    client.post(
        f"/applications/{chair_app_id}/files",
        headers={"X-CSRF-Token": csrf_c},
        data={"file_kind": "material"},
        files={
            "file": (
                "chair.docx",
                _make_docx_bytes("Статья председателя."),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert client.post(f"/applications/{chair_app_id}/generate-author-ref", headers={"X-CSRF-Token": csrf_c}).status_code == 200
    assert client.post(f"/applications/{chair_app_id}/submit", headers={"X-CSRF-Token": csrf_c}).status_code == 200

    csrf_s = _login(client, "secretary@sirius.ru")
    assert client.post(f"/applications/{chair_app_id}/accept", headers={"X-CSRF-Token": csrf_s}).status_code == 200
    _login(client, "admin@sirius.ru")
    all_users = client.get("/admin/users").json()
    e_ids = [
        chair2_id,
        next(u["id"] for u in all_users if u["login"] == "expert_karabelskiy@sirius.ru"),
        next(u["id"] for u in all_users if u["login"] == "expert_koroleva@sirius.ru"),
    ]
    csrf_s = _login(client, "secretary@sirius.ru")
    assert (
        client.put(
            f"/applications/{chair_app_id}/commission",
            headers={"X-CSRF-Token": csrf_s},
            json={"expert_ids": e_ids},
        ).status_code
        == 200
    )
    for exp_login, exp_pass in (
        ("chair2_test@sirius.ru", "Chair2Password123!"),
        ("expert_karabelskiy@sirius.ru", DEMO_PASS),
        ("expert_koroleva@sirius.ru", DEMO_PASS),
    ):
        csrf_e = _login(client, exp_login, exp_pass)
        assert (
            client.post(
                f"/applications/{chair_app_id}/reviews",
                headers={"X-CSRF-Token": csrf_e},
                json={"checkboxes": ["А", "Б"], "motivated_opinion": "ОК <тест>", "decision": "approve"},
            ).status_code
            == 200
        )
    csrf_s = _login(client, "secretary@sirius.ru")
    assert client.post(f"/applications/{chair_app_id}/conclusion", headers={"X-CSRF-Token": csrf_s}).status_code == 200

    csrf_c = _login(client, "chair@sirius.ru")
    self_approve = client.post(f"/applications/{chair_app_id}/approve", headers={"X-CSRF-Token": csrf_c})
    assert self_approve.status_code == 403

    # 7. Rate limit нельзя обойти заголовком X-Real-IP: testclient
    hit_429 = False
    for _ in range(25):
        rl_resp = client.post(
            "/auth/login",
            headers={"X-Test-RateLimit": "1", "X-Real-IP": "testclient"},
            json={"login": "nobody@sirius.ru", "password": "wrong"},
        )
        if rl_resp.status_code == 429:
            hit_429 = True
            break
    assert hit_429 is True


def test_admin_can_list_metadata_and_delete_applications(client: TestClient):
    # Не-админ не имеет доступа к /admin/applications
    _login(client, "author1@sirius.ru")
    assert client.get("/admin/applications").status_code == 403
    _login(client, "secretary@sirius.ru")
    assert client.get("/admin/applications").status_code == 403

    # Создаём тестовую заявку автором с файлом
    csrf_a = _login(client, "author1@sirius.ru")
    pub_date = add_working_days(date.today(), 22).isoformat()
    cr = client.post(
        "/applications",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "title": "Заявка для удаления администратором",
            "publication_place": "Тест",
            "publication_date": pub_date,
            "direction": "Биотехнологии",
            "pages_count": 2,
        },
    )
    assert cr.status_code == 200
    app_id = cr.json()["id"]
    assert (
        client.post(
            f"/applications/{app_id}/files",
            headers={"X-CSRF-Token": csrf_a},
            data={"file_kind": "material"},
            files={
                "file": (
                    "del_test.docx",
                    _make_docx_bytes("Секретный текст, недоступный админу."),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        ).status_code
        == 200
    )

    # Не-админ не может удалить заявку через /admin/applications/{id}
    assert client.delete(f"/admin/applications/{app_id}", headers={"X-CSRF-Token": csrf_a}).status_code == 403

    # Админ видит только метаданные (без files/reviews/conclusion_text), а /applications/{id} по-прежнему 403
    csrf_adm = _login(client, "admin@sirius.ru")
    assert client.get(f"/applications/{app_id}").status_code == 403
    admin_list = client.get("/admin/applications?search=удаления").json()
    item = next((a for a in admin_list if a["id"] == app_id), None)
    assert item is not None
    assert "files" not in item
    assert "reviews" not in item
    assert "conclusion_text" not in item

    # Админ удаляет заявку
    del_r = client.delete(f"/admin/applications/{app_id}", headers={"X-CSRF-Token": csrf_adm})
    assert del_r.status_code == 200
    assert del_r.json()["status"] == "deleted"
    assert client.delete(f"/admin/applications/{app_id}", headers={"X-CSRF-Token": csrf_adm}).status_code == 404

    _login(client, "secretary@sirius.ru")
    assert client.get(f"/applications/{app_id}").status_code == 403
    assert all(a["id"] != app_id for a in client.get("/applications").json())
    assert "Заявка для удаления администратором" not in client.get("/applications/export/csv").content.decode("utf-8-sig")

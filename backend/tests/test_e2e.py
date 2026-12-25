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
        json={"login": "newuser@sirius.ru", "password": "MyPassword123!", "full_name": "Дубликат"},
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
    assert "Ненашев Андрей Сергеевич" not in names
    assert "Сазонов Алексей Эдуардович" not in names
    assert {"Денисенко Наталья Дмитриевна", "Карабельский Александр Владимирович", "Рябикова Татьяна Викторовна"} <= names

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

    for exp_login in ["expert_rob@sirius.ru", "expert_karabelskiy@sirius.ru", "chair@sirius.ru"]:
        csrf_e = _login(client, exp_login)
        rev_r = client.post(
            f"/applications/{app_id}/reviews",
            headers={"X-CSRF-Token": csrf_e},
            json={"checkboxes": ["А", "Б"], "motivated_opinion": "Ограничений нет.", "decision": "approve"},
        )
        assert rev_r.status_code == 200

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

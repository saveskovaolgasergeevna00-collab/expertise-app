import io
import json
from datetime import date, datetime, timedelta, timezone

from docx import Document
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password, log_audit
import os
from app.models.models import (
    Application,
    ApplicationFile,
    CommissionAssignment,
    DirectoryItem,
    ExpertProfile,
    ExpertReview,
    User,
)
from app.services.docs_gen import (
    CHECKBOX_FORMULATIONS,
    assemble_conclusion_text,
    generate_conclusion_docx,
    generate_conclusion_pdf,
)
from app.services.files import extract_text_from_bytes, save_file_bytes
from app.services.routing import auto_select_commission


def _attach_seed_file(
    db: Session,
    app: Application,
    filename: str,
    file_kind: str,
    mime_type: str,
    uploaded_by: int,
    signed_by: str | None = None,
) -> None:
    src = settings.SEED_DATA_DIR / filename
    if not src.exists():
        return
    content = src.read_bytes()
    stored_name, sha256, size_bytes = save_file_bytes(filename, content)
    extracted = extract_text_from_bytes(filename, content)
    db.add(
        ApplicationFile(
            application_id=app.id,
            file_kind=file_kind,
            original_filename=filename,
            stored_filename=stored_name,
            mime_type=mime_type,
            size_bytes=size_bytes,
            version=1,
            sha256=sha256,
            uploaded_by=uploaded_by,
            signed_by=signed_by,
            signed_at=datetime.now(timezone.utc) if signed_by else None,
            extracted_text=extracted,
        )
    )


DEMO_USERS_SPEC: list[dict] = [
    {
        "login": "author1@sirius.ru",
        "full_name": "Соколов Иван Петрович",
        "role": "author",
        "position": "Обучающийся магистратуры",
        "department": "Научный центр информационных технологий и ИИ",
        "is_student": True,
        "supervisor_name": "Петров П.П.",
    },
    {
        "login": "author2@sirius.ru",
        "full_name": "Морозова Анна Сергеевна",
        "role": "author",
        "position": "Научный сотрудник",
        "department": "Научный центр генетики и наук о жизни",
        "is_student": False,
    },
    {
        "login": "secretary@sirius.ru",
        "full_name": "Евсеева Елена Викторовна",
        "role": "secretary",
        "position": "Секретарь КВЭК",
        "department": "Управление науки и инноваций",
    },
    {
        "login": "chair@sirius.ru",
        "full_name": "Денисенко Наталья Дмитриевна",
        "role": "chair",
        "position": "Руководитель центра ИС и передачи технологий (Председатель КВЭК)",
        "department": "Центр интеллектуальной собственности",
    },
    {
        "login": "expert_vac@sirius.ru",
        "full_name": "Сазонов Алексей Эдуардович",
        "role": "expert",
        "position": "Директор научного центра промышленных и аграрных биотехнологий",
        "department": "НЦ промышленных и аграрных биотехнологий",
    },
    {
        "login": "expert_karabelskiy@sirius.ru",
        "full_name": "Карабельский Александр Владимирович",
        "role": "expert",
        "position": "Научный руководитель научного центра трансляционной медицины",
        "department": "НЦ трансляционной медицины",
    },
    {
        "login": "expert_rob@sirius.ru",
        "full_name": "Ненашев Анатолий Сергеевич",
        "role": "expert",
        "position": "Доцент",
        "department": "НЦ информационных технологий и искусственного интеллекта",
    },
    {
        "login": "expert_ryabikova@sirius.ru",
        "full_name": "Рябикова Татьяна Владимировна",
        "role": "expert",
        "position": "Специалист-исследователь",
        "department": "НЦ информационных технологий и искусственного интеллекта",
    },
    {
        "login": "expert_koroleva@sirius.ru",
        "full_name": "Королёва Анастасия Павловна",
        "role": "expert",
        "position": "Руководитель группы",
        "department": "НЦ информационных технологий и искусственного интеллекта",
    },
    {
        "login": "expert_sinyukhin@sirius.ru",
        "full_name": "Синюхин Андрей Борисович",
        "role": "expert",
        "position": "Руководитель проекта",
        "department": "НЦ информационных технологий и искусственного интеллекта",
    },
    {
        "login": "admin@sirius.ru",
        "full_name": "Администратор Системы",
        "role": "admin",
        "position": "Администратор ИС",
        "department": "Департамент информационных технологий",
    },
]

DEMO_ACCOUNTS_CATALOG: list[dict[str, str]] = [
    {
        "login": u["login"],
        "full_name": u["full_name"],
        "role": u["role"],
        "position": u.get("position", ""),
        "department": u.get("department", ""),
    }
    for u in DEMO_USERS_SPEC
]


def _seed_directories(db: Session) -> None:
    if db.scalar(select(DirectoryItem.id).limit(1)) is not None:
        return

    directions = [
        ("DIR_ROB", "Математическая робототехника", {"route": "A"}),
        ("DIR_BIO", "Биотехнологии", {"route": "B"}),
        ("DIR_GEN", "Генетика и науки о жизни", {"route": "B"}),
        ("DIR_AI", "Информационные технологии и ИИ", {"route": "B"}),
        ("DIR_MED", "Трансляционная медицина", {"route": "B"}),
        ("DIR_OTHER", "Прочие направления", {"route": "B"}),
    ]
    for code, name, meta in directions:
        db.add(
            DirectoryItem(
                category="direction",
                code=code,
                name=name,
                meta_json=json.dumps(meta, ensure_ascii=False),
            )
        )

    for code, name in [
        ("article", "статья"),
        ("thesis", "тезисы доклада"),
        ("dissertation", "диссертация"),
        ("abstract", "автореферат"),
        ("monograph", "монография"),
    ]:
        db.add(DirectoryItem(category="material_type", code=code, name=name))

    for code, name in [
        ("NO_REF", "Отсутствует или некорректно оформлена авторская справка"),
        ("NO_ABSTRACT_RU", "Отсутствует обязательный реферат на русском языке"),
        ("BAD_FILE", "Нечитаемый файл материала или неверный формат"),
        ("NEED_INFO", "Недостаточно сведений об издании или соавторах"),
    ]:
        db.add(DirectoryItem(category="return_reason", code=code, name=name))

    for code, text in CHECKBOX_FORMULATIONS.items():
        db.add(DirectoryItem(category="checkbox_formula", code=code, name=text))

    db.add(
        DirectoryItem(
            category="commission_config",
            code="MIN_MEMBERS",
            name="Минимальный состав комиссии КВЭК",
            meta_json=json.dumps({"value": 3, "require_chair": True}, ensure_ascii=False),
        )
    )
    db.add(
        DirectoryItem(
            category="doc_template",
            code="TPL_AUTHOR_REF",
            name="Авторская справка (Приложение № 1 к Положению)",
            meta_json=json.dumps({"formats": ["pdf", "docx"]}, ensure_ascii=False),
        )
    )
    db.add(
        DirectoryItem(
            category="doc_template",
            code="TPL_CONCLUSION",
            name="Экспертное заключение КВЭК (Приложение № 2 к Положению)",
            meta_json=json.dumps({"formats": ["pdf", "docx"], "retention_years": 3}, ensure_ascii=False),
        )
    )
    db.flush()


def seed_database(db: Session) -> None:
    _seed_directories(db)

    if db.scalar(select(User.id).limit(1)) is not None:
        db.commit()
        return

    if not settings.DEMO_MODE:
        boot_login = (os.getenv("BOOTSTRAP_ADMIN_LOGIN") or "").strip().lower()
        boot_pass = os.getenv("BOOTSTRAP_ADMIN_PASSWORD") or ""
        if boot_login and len(boot_pass) >= 12:
            db.add(
                User(
                    login=boot_login,
                    password_hash=hash_password(boot_pass),
                    full_name="Администратор Системы",
                    role="admin",
                    position="Администратор ИС",
                    department="Департамент информационных технологий",
                )
            )
        db.commit()
        return

    demo_hash = hash_password("Sirius2026!")
    users_by_login: dict[str, User] = {}
    for spec in DEMO_USERS_SPEC:
        u = User(password_hash=demo_hash, **spec)
        db.add(u)
        db.flush()
        users_by_login[u.login] = u

    # Профили экспертов КВЭК согласно Положению (Приложение № 2 к приказу)
    expert_specs = [
        ("chair@sirius.ru", "A,B", True, True, "available", None),
        ("expert_vac@sirius.ru", "A,B", False, True, "vacation", "expert_karabelskiy@sirius.ru"),
        ("expert_karabelskiy@sirius.ru", "A,B", False, False, "available", None),
        ("expert_rob@sirius.ru", "A", False, True, "available", "expert_ryabikova@sirius.ru"),
        ("expert_ryabikova@sirius.ru", "A", False, False, "available", None),
        ("expert_koroleva@sirius.ru", "B", False, True, "available", "expert_sinyukhin@sirius.ru"),
        ("expert_sinyukhin@sirius.ru", "B", False, False, "available", None),
    ]
    for login, routes, is_chair, is_primary, status, dep_login in expert_specs:
        db.add(
            ExpertProfile(
                user_id=users_by_login[login].id,
                routes=routes,
                is_chair=is_chair,
                is_primary=is_primary,
                status=status,
                deputy_user_id=users_by_login[dep_login].id if dep_login else None,
            )
        )

    db.flush()

    author1 = users_by_login["author1@sirius.ru"]
    author2 = users_by_login["author2@sirius.ru"]
    now = datetime.now(timezone.utc)

    # 1. Заявка на экспертизе (Маршрут А, RU, отпуск Сазонова заменен на Карабельского)
    app1 = Application(
        reg_number="ЭК-2026-0001",
        author_id=author1.id,
        title="Тестовый алгоритм планирования траекторий роя учебных роботов",
        material_type="статья",
        coauthors_json=json.dumps(["Соколов И.П.", "Морозова А.С."], ensure_ascii=False),
        editors_json="[]",
        publication_place="Журнал «Вестник учебной робототехники»",
        publication_date=date(2027, 2, 15),
        language="ru",
        direction="Математическая робототехника",
        route="A",
        pages_count=2,
        is_student_work=True,
        supervisor_name="Петров П.П.",
        status="in_review",
        submitted_at=now - timedelta(days=2),
        accepted_at=now - timedelta(days=1),
        review_deadline=date.today() + timedelta(days=10),
        author_ref_signed_at=now - timedelta(days=2),
    )
    db.add(app1)
    db.flush()
    _attach_seed_file(
        db,
        app1,
        "test_article_ru.docx",
        "material",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        author1.id,
    )
    _attach_seed_file(
        db,
        app1,
        "signed_author_ref_student.pdf",
        "author_ref_signed",
        "application/pdf",
        author1.id,
        signed_by=author1.full_name,
    )
    sel1 = auto_select_commission(db, app1)
    for m in sel1["members"]:
        db.add(
            CommissionAssignment(
                application_id=app1.id,
                expert_id=m["expert_id"],
                role_in_commission=m["role_in_commission"],
                replaced_expert_id=m["replaced_expert_id"],
                assignment_reason=m["assignment_reason"],
            )
        )

    # 2. Новая заявка на иностранном языке с русским рефератом (Маршрут Б, статус pending)
    app2 = Application(
        reg_number=None,
        author_id=author1.id,
        title="Test Model of Plant Growth in Educational Greenhouse",
        title_ru="Тестовая модель роста растений в учебной теплице",
        material_type="статья",
        coauthors_json=json.dumps(["Соколов И.П.", "Морозова А.С."], ensure_ascii=False),
        editors_json="[]",
        publication_place="Journal of Educational Plant Science",
        publication_date=date(2027, 3, 1),
        language="en",
        direction="Биотехнологии",
        route="B",
        pages_count=2,
        is_student_work=True,
        supervisor_name="Петров П.П.",
        status="pending",
        submitted_at=now - timedelta(hours=5),
        author_ref_signed_at=now - timedelta(hours=5),
    )
    db.add(app2)
    db.flush()
    _attach_seed_file(
        db,
        app2,
        "test_article_en.docx",
        "material",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        author1.id,
    )
    _attach_seed_file(
        db,
        app2,
        "test_abstract_ru.docx",
        "abstract_ru",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        author1.id,
    )

    # 3. Заявка с конфликтом интересов эксперта Ненашев Андрей Сергеевич (принята секретарем, готова к автомаршрутизации)
    app3 = Application(
        reg_number="ЭК-2026-0002",
        author_id=author1.id,
        title="Тестовая статья с конфликтом интересов эксперта",
        material_type="статья",
        coauthors_json=json.dumps(["Соколов И.П.", "Ненашев Андрей Сергеевич"], ensure_ascii=False),
        editors_json="[]",
        publication_place="Журнал «Вестник учебной робототехники»",
        publication_date=date(2027, 2, 20),
        language="ru",
        direction="Математическая робототехника",
        route="A",
        pages_count=2,
        is_student_work=True,
        supervisor_name="Петров П.П.",
        status="accepted",
        submitted_at=now - timedelta(days=1),
        accepted_at=now - timedelta(hours=2),
        author_ref_signed_at=now - timedelta(days=1),
    )
    db.add(app3)
    db.flush()
    _attach_seed_file(
        db,
        app3,
        "test_article_ru.docx",
        "material",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        author1.id,
    )
    _attach_seed_file(
        db,
        app3,
        "signed_author_ref_student.pdf",
        "author_ref_signed",
        "application/pdf",
        author1.id,
        signed_by=author1.full_name,
    )

    # 4. Архивная заявка второго автора (для демонстрации архива, реестра и изоляции авторов)
    app4 = Application(
        reg_number="ЭК-2026-0003",
        author_id=author2.id,
        title="Анализ открытых датасетов метеорологических наблюдений ФТ «Сириус»",
        material_type="статья",
        coauthors_json=json.dumps(["Морозова А.С."], ensure_ascii=False),
        editors_json="[]",
        publication_place="Вестник науки «Сириус»",
        publication_date=date(2027, 4, 10),
        language="ru",
        direction="Информационные технологии и ИИ",
        route="B",
        pages_count=6,
        is_student_work=False,
        status="archived",
        submitted_at=now - timedelta(days=10),
        accepted_at=now - timedelta(days=9),
        author_ref_signed_at=now - timedelta(days=10),
        conclusion_reg_number="ЗК-2026-0001",
        conclusion_reg_date=date.today() - timedelta(days=1),
        chair_signed_at=now - timedelta(days=1),
        chair_signed_by="Денисенко Наталья Дмитриевна",
    )
    db.add(app4)
    db.flush()

    doc4 = Document()
    doc4.add_paragraph("Анализ открытых датасетов метеорологических наблюдений ФТ «Сириус»")
    doc4.add_paragraph("Учебный материал основан на открытых метеорологических данных и не содержит сведений ограниченного доступа.")
    buf4 = io.BytesIO()
    doc4.save(buf4)
    mat4_bytes = buf4.getvalue()
    mat4_stored, mat4_sha, mat4_len = save_file_bytes("meteo_sirius_open.docx", mat4_bytes)
    db.add(
        ApplicationFile(
            application_id=app4.id,
            file_kind="material",
            original_filename="meteo_sirius_open.docx",
            stored_filename=mat4_stored,
            mime_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            size_bytes=mat4_len,
            version=1,
            sha256=mat4_sha,
            uploaded_by=author2.id,
            extracted_text=extract_text_from_bytes("meteo_sirius_open.docx", mat4_bytes),
        )
    )

    comm4_users = [
        users_by_login["chair@sirius.ru"],
        users_by_login["expert_karabelskiy@sirius.ru"],
        users_by_login["expert_koroleva@sirius.ru"],
    ]
    revs4: list[ExpertReview] = []
    for u in comm4_users:
        db.add(
            CommissionAssignment(
                application_id=app4.id,
                expert_id=u.id,
                role_in_commission="chair" if u.role == "chair" else "member",
                assignment_reason="Основной состав КВЭК",
            )
        )
        rev = ExpertReview(
            application_id=app4.id,
            expert_id=u.id,
            checkboxes_json=json.dumps(["А", "Б"], ensure_ascii=False),
            motivated_opinion="Открытые учебные данные, ограничений для публикации нет.",
            decision="approve",
            signed_at=now - timedelta(days=2),
        )
        db.add(rev)
        revs4.append(rev)
    db.flush()

    dec4, text4 = assemble_conclusion_text(app4, revs4)
    app4.conclusion_decision = dec4
    app4.conclusion_text = text4

    pdf_bytes = generate_conclusion_pdf(app4, author2, comm4_users, revs4)
    pdf_stored, pdf_sha, pdf_len = save_file_bytes("conclusion_3.pdf", pdf_bytes)
    db.add(
        ApplicationFile(
            application_id=app4.id,
            file_kind="conclusion_pdf",
            original_filename="Заключение_ЭК-2026-0003.pdf",
            stored_filename=pdf_stored,
            mime_type="application/pdf",
            size_bytes=pdf_len,
            version=1,
            sha256=pdf_sha,
            uploaded_by=users_by_login["secretary@sirius.ru"].id,
            signed_by="Денисенко Наталья Дмитриевна",
            signed_at=app4.chair_signed_at,
            extracted_text=extract_text_from_bytes("conclusion_3.pdf", pdf_bytes),
        )
    )
    docx_bytes = generate_conclusion_docx(app4, author2, comm4_users, revs4)
    docx_stored, docx_sha, docx_len = save_file_bytes("conclusion_3.docx", docx_bytes)
    db.add(
        ApplicationFile(
            application_id=app4.id,
            file_kind="conclusion_docx",
            original_filename="Заключение_ЭК-2026-0003.docx",
            stored_filename=docx_stored,
            mime_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            size_bytes=docx_len,
            version=1,
            sha256=docx_sha,
            uploaded_by=users_by_login["secretary@sirius.ru"].id,
            signed_by="Денисенко Наталья Дмитриевна",
            signed_at=app4.chair_signed_at,
            extracted_text=extract_text_from_bytes("conclusion_3.docx", docx_bytes),
        )
    )

    log_audit(
        db,
        None,
        "SEED_DATABASE",
        "system",
        None,
        {"users": len(users_by_login), "applications": 4},
        "127.0.0.1",
    )
    db.commit()

def _short_fio(full_name: str) -> str:
    parts = [p for p in (full_name or "").strip().split() if p]
    if len(parts) >= 3:
        return f"{parts[0]} {parts[1][0]}.{parts[2][0]}."
    if len(parts) == 2:
        return f"{parts[0]} {parts[1][0]}."
    return full_name or ""

import glob
import io
import json
from datetime import datetime
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

from app.models.models import Application, ExpertReview, User

CHECKBOX_FORMULATIONS: dict[str, str] = {
    "А": "А. Материалы не содержат сведений, составляющих государственную тайну, и не подлежат засекречиванию.",
    "Б": "Б. Материалы не содержат сведений из списков контролируемых товаров и технологий; лицензия ФСТЭК России не требуется.",
    "В": "В. Материалы содержат сведения, составляющие государственную, служебную или коммерческую тайну; открытая публикация запрещена.",
    "Г": "Г. Материалы содержат сведения из списка контролируемых товаров и технологий; требуется лицензия ФСТЭК России или разрешение Комиссии по экспортному контролю.",
    "Д": "Д. Требуется проведение дополнительной экспертизы во внешней организации или во ФСТЭК России.",
    "Е": "Е. Возможен объект интеллектуальной собственности; рекомендуется оформление предварительной патентной заявки.",
    "Ж": "Ж. Представленных сведений недостаточно; требуется дополнительная информация или возврат материалов автору.",
}

_FONT_REGISTERED = False


def _ensure_cyrillic_fonts() -> tuple[str, str]:
    global _FONT_REGISTERED
    if _FONT_REGISTERED:
        return "DejaVuSans", "DejaVuSans-Bold"

    regular_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        *glob.glob("/usr/share/fonts/**/DejaVuSans.ttf", recursive=True),
        *glob.glob("/usr/share/fonts/**/LiberationSans-Regular.ttf", recursive=True),
    ]
    bold_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        *glob.glob("/usr/share/fonts/**/DejaVuSans-Bold.ttf", recursive=True),
        *glob.glob("/usr/share/fonts/**/LiberationSans-Bold.ttf", recursive=True),
    ]

    reg_path = next((p for p in regular_candidates if Path(p).exists()), None)
    bold_path = next((p for p in bold_candidates if Path(p).exists()), None)

    if reg_path:
        pdfmetrics.registerFont(TTFont("DejaVuSans", reg_path))
        if bold_path:
            pdfmetrics.registerFont(TTFont("DejaVuSans-Bold", bold_path))
        else:
            pdfmetrics.registerFont(TTFont("DejaVuSans-Bold", reg_path))
        _FONT_REGISTERED = True
        return "DejaVuSans", "DejaVuSans-Bold"

    return "Helvetica", "Helvetica-Bold"


def review_decision(codes: list[str]) -> str:
    if "В" in codes:
        return "reject"
    if "Д" in codes:
        return "extra_review"
    if "Ж" in codes:
        return "return_to_author"
    return "approve"


def requires_extra_review(reviews: list[ExpertReview]) -> bool:
    decisions = {review.decision for review in reviews}
    if len(decisions) > 1 or "extra_review" in decisions:
        return True
    codes = {code for review in reviews for code in json.loads(review.checkboxes_json or "[]")}
    return "Д" in codes or {"А", "В"} <= codes or {"Б", "Г"} <= codes


def assemble_conclusion_text(
    app: Application, reviews: list[ExpertReview]
) -> tuple[str, str]:
    codes: set[str] = set()
    opinions: list[str] = []
    for rev in reviews:
        try:
            rev_codes = json.loads(rev.checkboxes_json or "[]")
            codes.update(str(c).strip().upper() for c in rev_codes)
        except json.JSONDecodeError:
            pass
        if rev.motivated_opinion.strip():
            opinions.append(rev.motivated_opinion.strip())

    ordered_codes = [c for c in ["А", "Б", "В", "Г", "Д", "Е", "Ж"] if c in codes]
    needs_extra = requires_extra_review(reviews)
    if needs_extra:
        ordered_codes = ["Д"]

    formulations = [CHECKBOX_FORMULATIONS[c] for c in ordered_codes if c in CHECKBOX_FORMULATIONS]

    if needs_extra:
        decision = "extra_review"
        summary = (
            f"По материалам «{app.title}» требуется проведение дополнительной экспертизы "
            "во внешней организации или во ФСТЭК России."
        )
    elif "В" in codes:
        decision = "rejected"
        summary = (
            f"Материалы «{app.title}» НЕ МОГУТ БЫТЬ ОПУБЛИКОВАНЫ открыто в связи с наличием "
            "сведений ограниченного доступа (государственной, служебной или коммерческой тайны)."
        )
    elif "Ж" in codes:
        decision = "returned"
        summary = (
            f"Материалы «{app.title}» направляются на доработку автору ввиду недостаточности сведений."
        )
    else:
        decision = "approved"
        extra_notes = []
        if "Г" in codes:
            extra_notes.append("при условии получения лицензии ФСТЭК России / разрешения КЭК")
        if "Е" in codes:
            extra_notes.append("с рекомендацией оформления предварительной патентной заявки")
        suffix = f" ({'; '.join(extra_notes)})" if extra_notes else ""
        pub_date_str = app.publication_date.strftime("%d.%m.%Y")
        summary = (
            f"Материалы «{app.title}» могут быть опубликованы в «{app.publication_place or 'указанном издании'}» "
            f"(планируемая дата публикации: {pub_date_str}){suffix}."
        )

    lines = [
        "Выбранные формулировки КВЭК:",
        *formulations,
        "",
        f"Итоговое решение: {summary}",
    ]
    if opinions:
        lines.extend(["", "Мотивированные мнения экспертов:", *[f"- {op}" for op in opinions]])

    return decision, "\n".join(lines)


def format_initials(full_name: str) -> str:
    """Преобразует 'Карабельский Александр Владимирович' -> 'Карабельский А.В.' для официальных документов."""
    cleaned = " ".join(full_name.replace(",", " ").split())
    parts = cleaned.split()
    if len(parts) < 2:
        return cleaned
    surname = parts[0]
    rest = parts[1:3]
    # Если уже переданы инициалы (например 'А.В.') — оставляем как есть
    if all(len(p.rstrip(".")) <= 2 for p in rest):
        return f"{surname} {' '.join(rest)}"
    initials = "".join(f"{p[0].upper()}." for p in rest if p)
    return f"{surname} {initials}"


def _format_coauthors(app: Application, author_user: User) -> str:
    try:
        coauthors = json.loads(app.coauthors_json or "[]")
    except json.JSONDecodeError:
        coauthors = []
    if coauthors:
        return ", ".join(format_initials(str(c)) for c in coauthors)
    return format_initials(author_user.full_name)


def generate_author_reference_docx(
    app: Application, author_user: User, signed_at: datetime
) -> bytes:
    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Times New Roman"
    style.font.size = Pt(11)

    p_app = doc.add_paragraph()
    p_app.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p_app.add_run(
        "Приложение № 1\n"
        "к положению о проведении экспертизы материалов,\n"
        "предназначенных к открытому опубликованию\n"
        "в АНОО ВО «Университет «Сириус»"
    )

    h = doc.add_paragraph()
    h.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run_h = h.add_run("АВТОРСКАЯ СПРАВКА")
    run_h.bold = True
    run_h.font.size = Pt(14)

    authors_line = _format_coauthors(app, author_user)
    doc.add_paragraph(f"Я, {authors_line},")
    doc.add_paragraph(
        f"автор(ы) материала ({app.material_type}): «{app.title}» "
        f"в количестве {app.pages_count} листов, подтверждаю, что в представленных материалах, "
        f"предназначенных для опубликования в «{app.publication_place or 'указанном издании'}», "
        "не содержится сведений, составляющих государственную тайну, служебную или "
        "коммерческую тайну, препятствующих открытой публикации."
    )
    doc.add_paragraph(
        "Сообщаю, что мне известно о персональной ответственности автора за разглашение "
        "сведений, составляющих государственную тайну, подлежащих защите законами РФ о "
        "защите объектов интеллектуальной собственности."
    )
    doc.add_paragraph(
        "В предлагаемом к опубликованию тексте нет данных по незащищенным объектам "
        "интеллектуальной собственности других авторов."
    )
    doc.add_paragraph(
        "Согласен на использование результатов своей работы безвозмездно в АНОО ВО "
        "«Университет «Сириус» для учебного процесса."
    )

    doc.add_paragraph(
        f"Автор: {format_initials(author_user.full_name)} — электронная подпись зафиксирована "
        f"{signed_at.strftime('%d.%m.%Y %H:%M UTC')}"
    )
    if app.is_student_work:
        sup = _short_fio(app.supervisor_name) or author_user.supervisor_name or "Научный руководитель (требуется подпись)"
        doc.add_paragraph(f"Научный руководитель (для обучающихся): {format_initials(sup)}")

    doc.add_paragraph(f"Дата: «{signed_at.strftime('%d')}» {signed_at.strftime('%m.%Y')} г.")

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _xml(val: object) -> str:
    return xml_escape("" if val is None else str(val))


def generate_author_reference_pdf(
    app: Application, author_user: User, signed_at: datetime
) -> bytes:
    font_reg, font_bold = _ensure_cyrillic_fonts()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, rightMargin=40, leftMargin=40, topMargin=40, bottomMargin=40)
    styles = getSampleStyleSheet()
    normal = ParagraphStyle("RusNormal", parent=styles["Normal"], fontName=font_reg, fontSize=10.5, leading=15)
    right = ParagraphStyle("RusRight", parent=normal, alignment=2, fontSize=9.5, leading=13)
    center_bold = ParagraphStyle("RusTitle", parent=normal, alignment=1, fontName=font_bold, fontSize=13, spaceAfter=12)

    authors_line = _xml(_format_coauthors(app, author_user))
    story = [
        Paragraph(
            "Приложение № 1<br/>к положению о проведении экспертизы материалов,<br/>"
            "предназначенных к открытому опубликованию<br/>в АНОО ВО «Университет «Сириус»",
            right,
        ),
        Spacer(1, 12),
        Paragraph("АВТОРСКАЯ СПРАВКА", center_bold),
        Paragraph(f"Я, {authors_line},", normal),
        Spacer(1, 6),
        Paragraph(
            f"автор(ы) материала ({_xml(app.material_type)}): «{_xml(app.title)}» в количестве {app.pages_count} листов, "
            f"подтверждаю, что в представленных материалах, предназначенных для опубликования в "
            f"«{_xml(app.publication_place or 'указанном издании')}», не содержится сведений, составляющих "
            "государственную тайну, служебную или коммерческую тайну, препятствующих открытой публикации.",
            normal,
        ),
        Spacer(1, 6),
        Paragraph(
            "Сообщаю, что мне известно о персональной ответственности автора за разглашение сведений, "
            "составляющих государственную тайну, подлежащих защите законами РФ о защите объектов "
            "интеллектуальной собственности.",
            normal,
        ),
        Spacer(1, 6),
        Paragraph(
            "В предлагаемом к опубликованию тексте нет данных по незащищенным объектам "
            "интеллектуальной собственности других авторов.",
            normal,
        ),
        Spacer(1, 6),
        Paragraph(
            "Согласен на использование результатов своей работы безвозмездно в АНОО ВО «Университет «Сириус» для учебного процесса.",
            normal,
        ),
        Spacer(1, 12),
        Paragraph(
            f"Автор: {_xml(format_initials(author_user.full_name))} (подписано в системе {signed_at.strftime('%d.%m.%Y %H:%M UTC')})",
            normal,
        ),
    ]
    if app.is_student_work:
        sup = _short_fio(app.supervisor_name) or author_user.supervisor_name or "Научный руководитель"
        story.append(Spacer(1, 6))
        story.append(Paragraph(f"Научный руководитель: {_xml(format_initials(sup))}", normal))

    story.append(Spacer(1, 10))
    story.append(Paragraph(f"Дата: {signed_at.strftime('%d.%m.%Y')}", normal))

    doc.build(story)
    return buf.getvalue()


def generate_conclusion_docx(
    app: Application,
    author_user: User,
    commission_users: list[User],
    reviews: list[ExpertReview],
) -> bytes:
    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Times New Roman"
    style.font.size = Pt(11)

    p_app = doc.add_paragraph()
    p_app.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p_app.add_run(
        "УТВЕРЖДАЮ\n"
        f"Председатель КВЭК АНОО ВО «Университет «Сириус»\n"
        f"{format_initials(app.chair_signed_by) if app.chair_signed_by else 'Денисенко Н.Д.'}\n"
        f"{app.chair_signed_at.strftime('%d.%m.%Y %H:%M UTC') if app.chair_signed_at else 'На утверждении'}"
    )

    h = doc.add_paragraph()
    h.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run_h = h.add_run("ЭКСПЕРТНОЕ ЗАКЛЮЧЕНИЕ № " + (app.conclusion_reg_number or app.reg_number or f"ЗК-{app.id}"))
    run_h.bold = True
    run_h.font.size = Pt(13)

    reg_date = (app.conclusion_reg_date or datetime.now().date()).strftime("%d.%m.%Y")
    doc.add_paragraph(
        f"Комиссия по экспортному контролю (КВЭК), действующая на основании приказа от 01.10.2026 № 1557-ОД-У, "
        f"рассмотрела от {reg_date} материал ({app.material_type}): «{app.title}»."
    )
    doc.add_paragraph(f"Автор(ы): {_format_coauthors(app, author_user)}")
    doc.add_paragraph(f"Направление: {app.direction} (Маршрут {app.route})")
    doc.add_paragraph(f"Место публикации: {app.publication_place or 'Не указано'}")

    doc.add_paragraph(app.conclusion_text or "")

    doc.add_paragraph("Подписи членов КВЭК:")
    review_by_expert = {r.expert_id: r for r in reviews}
    for member in commission_users:
        rev = review_by_expert.get(member.id)
        stamp = (
            f"подписано {rev.signed_at.strftime('%d.%m.%Y %H:%M UTC')}"
            if rev
            else "ожидает подписи"
        )
        doc.add_paragraph(f"- {format_initials(member.full_name)} ({member.position or 'Член КВЭК'}): {stamp}")

    doc.add_paragraph(
        "Заключение оформлено в 2-х экземплярах (срок хранения — не менее 3 лет; второй экземпляр доступен автору)."
    )

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def generate_conclusion_pdf(
    app: Application,
    author_user: User,
    commission_users: list[User],
    reviews: list[ExpertReview],
) -> bytes:
    font_reg, font_bold = _ensure_cyrillic_fonts()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, rightMargin=40, leftMargin=40, topMargin=40, bottomMargin=40)
    styles = getSampleStyleSheet()
    normal = ParagraphStyle("RusNormal", parent=styles["Normal"], fontName=font_reg, fontSize=10, leading=14)
    right = ParagraphStyle("RusRight", parent=normal, alignment=2, fontSize=9.5, leading=13)
    center_bold = ParagraphStyle("RusTitle", parent=normal, alignment=1, fontName=font_bold, fontSize=12.5, spaceAfter=10)

    reg_num = app.conclusion_reg_number or app.reg_number or f"ЗК-{app.id}"
    reg_date = (app.conclusion_reg_date or datetime.now().date()).strftime("%d.%m.%Y")
    chair_line = (
        app.chair_signed_at.strftime("%d.%m.%Y %H:%M UTC")
        if app.chair_signed_at
        else "На утверждении"
    )

    story = [
        Paragraph(
            f"УТВЕРЖДАЮ<br/>Председатель КВЭК АНОО ВО «Университет «Сириус»<br/>"
            f"{_xml(format_initials(app.chair_signed_by) if app.chair_signed_by else 'Денисенко Н.Д.')}<br/>{_xml(chair_line)}",
            right,
        ),
        Spacer(1, 10),
        Paragraph(f"ЭКСПЕРТНОЕ ЗАКЛЮЧЕНИЕ № {_xml(reg_num)}", center_bold),
        Paragraph(
            f"Комиссия по экспортному контролю (КВЭК), действующая на основании приказа от 01.10.2026 № 1557-ОД-У, "
            f"рассмотрела от {_xml(reg_date)} материал ({_xml(app.material_type)}): «{_xml(app.title)}».",
            normal,
        ),
        Spacer(1, 4),
        Paragraph(f"Автор(ы): {_xml(_format_coauthors(app, author_user))}", normal),
        Paragraph(f"Направление: {_xml(app.direction)} (Маршрут {_xml(app.route)})", normal),
        Paragraph(f"Место публикации: {_xml(app.publication_place or 'Не указано')}", normal),
        Spacer(1, 8),
    ]

    for line in (app.conclusion_text or "").splitlines():
        if line.strip():
            story.append(Paragraph(_xml(line), normal))
        else:
            story.append(Spacer(1, 4))

    story.append(Spacer(1, 8))
    story.append(Paragraph("Подписи членов КВЭК:", normal))
    review_by_expert = {r.expert_id: r for r in reviews}
    for member in commission_users:
        rev = review_by_expert.get(member.id)
        stamp = (
            f"подписано {rev.signed_at.strftime('%d.%m.%Y %H:%M UTC')}"
            if rev
            else "ожидает подписи"
        )
        story.append(Paragraph(f"- {_xml(format_initials(member.full_name))} ({_xml(member.position or 'Член КВЭК')}): {_xml(stamp)}", normal))

    story.append(Spacer(1, 8))
    story.append(
        Paragraph(
            "Заключение оформлено в 2-х экземплярах (срок хранения — не менее 3 лет; второй экземпляр доступен автору).",
            normal,
        )
    )

    doc.build(story)
    return buf.getvalue()

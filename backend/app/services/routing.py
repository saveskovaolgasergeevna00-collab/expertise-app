import json
import re
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models.models import Application, CommissionAssignment, DirectoryItem, ExpertProfile, User

# Праздничные нерабочие дни РФ (2026-2027) для расчета 15 рабочих дней
RU_HOLIDAYS_2026_2027: set[date] = {
    # 2026
    date(2026, 1, 1), date(2026, 1, 2), date(2026, 1, 3), date(2026, 1, 4),
    date(2026, 1, 5), date(2026, 1, 6), date(2026, 1, 7), date(2026, 1, 8), date(2026, 1, 9),
    date(2026, 2, 23), date(2026, 3, 8), date(2026, 3, 9),
    date(2026, 5, 1), date(2026, 5, 9), date(2026, 5, 11),
    date(2026, 6, 12), date(2026, 11, 4), date(2026, 12, 31),
    # 2027
    date(2027, 1, 1), date(2027, 1, 2), date(2027, 1, 3), date(2027, 1, 4),
    date(2027, 1, 5), date(2027, 1, 6), date(2027, 1, 7), date(2027, 1, 8),
    date(2027, 2, 22), date(2027, 2, 23), date(2027, 3, 8),
    date(2027, 5, 1), date(2027, 5, 3), date(2027, 5, 9), date(2027, 5, 10),
    date(2027, 6, 12), date(2027, 6, 14), date(2027, 11, 4), date(2027, 11, 5), date(2027, 12, 31),
}


def sirius_today() -> date:
    return datetime.now(timezone(timedelta(hours=3))).date()


def is_working_day(day: date) -> bool:
    if day == date(2027, 2, 20):
        return True
    return day.weekday() < 5 and day not in RU_HOLIDAYS_2026_2027


def count_working_days(start_day: date, end_day: date) -> int:
    if end_day <= start_day:
        return 0
    count = 0
    cur = start_day + timedelta(days=1)
    while cur <= end_day:
        if is_working_day(cur):
            count += 1
        cur += timedelta(days=1)
    return count


def add_working_days(start_day: date, working_days: int) -> date:
    cur = start_day
    added = 0
    while added < working_days:
        cur += timedelta(days=1)
        if is_working_day(cur):
            added += 1
    return cur


def validate_publication_deadline(
    publication_date: date,
    today: date | None = None,
    min_working_days: int = 15,
) -> tuple[bool, int]:
    ref_today = today or sirius_today()
    days_left = count_working_days(ref_today, publication_date)
    return days_left >= min_working_days, days_left


def determine_route(direction: str) -> str:
    normalized = " ".join(direction.lower().strip().split())
    if normalized == "математическая робототехника":
        return "A"
    return "B"


def _extract_surname_and_initials(full_or_short_name: str) -> tuple[str, str]:
    cleaned = re.sub(r"[.,]", " ", full_or_short_name.strip().lower())
    tokens = [t for t in cleaned.split() if t]
    if not tokens:
        return "", ""
    # Вариант "И.П. Соколов" -> инициалы в начале, фамилия в конце
    if len(tokens) >= 2 and all(len(t) == 1 for t in tokens[:-1]) and len(tokens[-1]) > 1:
        surname = tokens[-1]
        initials = "".join(t[0] for t in tokens[:-1])
        return surname, initials
    # Вариант "Соколов И.П." или "Соколов Иван Петрович"
    surname = tokens[0]
    initials = "".join(t[0] for t in tokens[1:3])
    return surname, initials


def names_match(name_a: str, name_b: str) -> bool:
    s_a, init_a = _extract_surname_and_initials(name_a)
    s_b, init_b = _extract_surname_and_initials(name_b)
    if not s_a or not s_b or s_a != s_b:
        return False
    if init_a and init_b:
        return init_a[0] == init_b[0] and (
            len(init_a) == 1 or len(init_b) == 1 or init_a == init_b
        )
    return True


def has_conflict_of_interest(
    expert_user: User,
    app: Application,
    author_user: User | None = None,
) -> tuple[bool, str]:
    if author_user and (
        expert_user.id == author_user.id
        or names_match(expert_user.full_name, author_user.full_name)
    ):
        return True, f"Эксперт {expert_user.full_name} является автором материала"

    try:
        coauthors = json.loads(app.coauthors_json or "[]")
    except json.JSONDecodeError:
        coauthors = []
    for coauthor in coauthors:
        if isinstance(coauthor, str) and names_match(expert_user.full_name, coauthor):
            return True, f"Эксперт {expert_user.full_name} указан в соавторах материала"

    try:
        editors = json.loads(app.editors_json or "[]")
    except json.JSONDecodeError:
        editors = []
    for editor in editors:
        if isinstance(editor, str) and names_match(expert_user.full_name, editor):
            return True, f"Эксперт {expert_user.full_name} указан редактором материала"

    return False, ""


STATUS_LABELS_RU = {
    "vacation": "в отпуске",
    "sick_leave": "на больничном",
    "business_trip": "в командировке",
    "sick_leave": "на больничном",
    "inactive": "неактивен",
}

ACTIVE_WORKLOAD_STATUSES = {"in_review", "extra_review", "reviews_collected", "on_signing"}


def _get_expert_workload_map(
    db: Session,
    exclude_app_id: int | None = None,
) -> dict[int, int]:
    stmt = (
        select(CommissionAssignment.expert_id, func.count(CommissionAssignment.id))
        .join(Application, Application.id == CommissionAssignment.application_id)
        .where(Application.status.in_(ACTIVE_WORKLOAD_STATUSES))
    )
    if exclude_app_id is not None:
        stmt = stmt.where(Application.id != exclude_app_id)
    rows = db.execute(stmt.group_by(CommissionAssignment.expert_id)).all()
    return {int(eid): int(cnt) for eid, cnt in rows}


def can_substitute(profile: ExpertProfile, deputy: ExpertProfile, route: str | None = None) -> bool:
    routes = {route} if route else set(profile.routes.split(","))
    return (
        deputy.user_id != profile.user_id
        and deputy.user.is_active
        and deputy.status == "available"
        and deputy.user.role == profile.user.role
        and bool(routes.intersection(deputy.routes.split(",")))
    )


def minimum_commission_size(db: Session) -> int:
    item = db.scalar(select(DirectoryItem).where(
        DirectoryItem.category == "commission_config",
        DirectoryItem.code == "MIN_MEMBERS",
        DirectoryItem.is_active.is_(True),
    ))
    if item:
        try:
            value = json.loads(item.meta_json).get("value")
            if type(value) is int and value >= 3:
                return value
        except (ValueError, AttributeError):
            pass
    return 3


def auto_select_commission(db: Session, app: Application) -> dict:
    minimum = minimum_commission_size(db)
    route = determine_route(app.direction)
    author_user = db.get(User, app.author_id)
    workload_map = _get_expert_workload_map(db, exclude_app_id=app.id)

    profiles = db.scalars(
        select(ExpertProfile)
        .where(ExpertProfile.user.has(User.is_active & User.role.in_(("expert", "chair"))))
        .options(joinedload(ExpertProfile.user), joinedload(ExpertProfile.deputy_user))
    ).all()

    route_profiles = [
        p for p in profiles
        if route in [r.strip() for r in p.routes.split(",")]
    ]
    primary_profiles = [p for p in route_profiles if p.is_primary]
    primary_profiles.sort(
        key=lambda p: (p.user.role != "chair", workload_map.get(p.user_id, 0), p.user_id)
    )

    selected: list[dict] = []
    selected_ids: set[int] = set()
    notes: list[str] = []
    balanced_by_load = False

    profile_by_user_id = {p.user_id: p for p in profiles}

    for prof in primary_profiles:
        primary_user = prof.user
        primary_load = workload_map.get(primary_user.id, 0)
        conflict, conflict_msg = has_conflict_of_interest(primary_user, app, author_user)

        deputy = prof.deputy_user
        dep_prof = profile_by_user_id.get(deputy.id) if deputy else None
        dep_available = dep_prof is not None and can_substitute(prof, dep_prof, route)

        if not conflict and prof.status == "available":
            if primary_user.role == "expert" and deputy and dep_available:
                dep_conflict, _ = has_conflict_of_interest(deputy, app, author_user)
                dep_load = workload_map.get(deputy.id, 0)
                if (
                    not dep_conflict
                    and deputy.id not in selected_ids
                    and primary_load - dep_load >= 2
                ):
                    selected_ids.add(deputy.id)
                    reason = (
                        f"Балансировка нагрузки: {deputy.full_name} (заявок: {dep_load}) "
                        f"вместо {primary_user.full_name} (заявок: {primary_load})"
                    )
                    selected.append({
                        "expert_id": deputy.id,
                        "full_name": deputy.full_name,
                        "role_in_commission": "member",
                        "replaced_expert_id": primary_user.id,
                        "replaced_expert_name": primary_user.full_name,
                        "assignment_reason": reason,
                        "active_load": dep_load,
                    })
                    notes.append(reason)
                    balanced_by_load = True
                    continue

            if primary_user.id not in selected_ids:
                selected_ids.add(primary_user.id)
                selected.append({
                    "expert_id": primary_user.id,
                    "full_name": primary_user.full_name,
                    "role_in_commission": "chair" if prof.user.role == "chair" else "member",
                    "replaced_expert_id": None,
                    "replaced_expert_name": None,
                    "assignment_reason": f"Основной состав КВЭК (активных заявок: {primary_load})",
                    "active_load": primary_load,
                })
            continue

        reason_prefix = (
            f"Конфликт интересов ({conflict_msg})"
            if conflict
            else f"Отсутствие ({STATUS_LABELS_RU.get(prof.status, prof.status)})"
        )
        notes.append(f"Исключен {primary_user.full_name}: {reason_prefix}")

        if deputy and dep_available:
            dep_conflict, _ = has_conflict_of_interest(deputy, app, author_user)
            if not dep_conflict and deputy.id not in selected_ids:
                dep_load = workload_map.get(deputy.id, 0)
                selected_ids.add(deputy.id)
                reason = f"Замена {primary_user.full_name}: {reason_prefix}"
                selected.append({
                    "expert_id": deputy.id,
                    "full_name": deputy.full_name,
                    "role_in_commission": "chair" if prof.user.role == "chair" else "member",
                    "replaced_expert_id": primary_user.id,
                    "replaced_expert_name": primary_user.full_name,
                    "assignment_reason": reason,
                    "active_load": dep_load,
                })
                notes.append(f"Назначен замещающий эксперт: {deputy.full_name} (активных заявок: {dep_load})")

    # Добор до минимального состава с учетом текущей нагрузки
    if len(selected) < minimum:
        other_profiles = [p for p in profiles if p not in route_profiles]
        fallback_pool = sorted(
            route_profiles,
            key=lambda p: (workload_map.get(p.user_id, 0), not p.is_primary, p.user_id),
        ) + sorted(
            other_profiles,
            key=lambda p: (workload_map.get(p.user_id, 0), not p.is_primary, p.user_id),
        )
        for prof in fallback_pool:
            if len(selected) >= minimum:
                break
            cand = prof.user
            if prof.status != "available" or cand.id in selected_ids:
                continue
            cand_conflict, _ = has_conflict_of_interest(cand, app, author_user)
            if cand_conflict:
                continue
            cand_load = workload_map.get(cand.id, 0)
            selected_ids.add(cand.id)
            selected.append({
                "expert_id": cand.id,
                "full_name": cand.full_name,
                "role_in_commission": "chair" if prof.user.role == "chair" else "member",
                "replaced_expert_id": None,
                "replaced_expert_name": None,
                "assignment_reason": f"Добор до минимального состава КВЭК (активных заявок: {cand_load})",
                "active_load": cand_load,
            })

    if not any(member["role_in_commission"] == "chair" for member in selected):
        notes.append("Нет доступного председателя КВЭК. Выберите председателя вручную.")

    if not balanced_by_load:
        notes.append("Подбор выполнен с учетом текущей нагрузки экспертов.")

    return {
        "route": route,
        "minimum_members": minimum,
        "members": selected,
        "notes": notes,
    }

from datetime import date, datetime, timezone

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    login: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    position: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    department: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_student: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    supervisor_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    expert_profile: Mapped["ExpertProfile | None"] = relationship(
        "ExpertProfile",
        back_populates="user",
        foreign_keys="ExpertProfile.user_id",
        uselist=False,
    )
    applications: Mapped[list["Application"]] = relationship(
        "Application",
        back_populates="author",
        foreign_keys="Application.author_id",
    )


class ExpertProfile(Base):
    __tablename__ = "expert_profiles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    routes: Mapped[str] = mapped_column(String(32), default="A,B", nullable=False)
    is_chair: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="available", nullable=False)
    deputy_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    user: Mapped["User"] = relationship(
        "User", back_populates="expert_profile", foreign_keys=[user_id]
    )
    deputy_user: Mapped["User | None"] = relationship(
        "User", foreign_keys=[deputy_user_id]
    )


class DirectoryItem(Base):
    __tablename__ = "directory_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(500), nullable=False)
    meta_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Application(Base):
    __tablename__ = "applications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    reg_number: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True, index=True)
    author_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    title_ru: Mapped[str | None] = mapped_column(String(500), nullable=True)
    material_type: Mapped[str] = mapped_column(String(128), default="статья", nullable=False)
    coauthors_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    editors_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    publication_place: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    publication_date: Mapped[date] = mapped_column(Date, nullable=False)
    language: Mapped[str] = mapped_column(String(16), default="ru", nullable=False)
    direction: Mapped[str] = mapped_column(String(255), default="Прочие направления", nullable=False)
    route: Mapped[str] = mapped_column(String(8), default="B", nullable=False)
    pages_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    is_student_work: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    supervisor_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False, index=True)
    return_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    secretary_comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_deadline: Mapped[date | None] = mapped_column(Date, nullable=True)
    author_ref_signed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    conclusion_reg_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    conclusion_reg_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    conclusion_decision: Mapped[str | None] = mapped_column(String(64), nullable=True)
    conclusion_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    chair_signed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    chair_signed_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    author: Mapped["User"] = relationship("User", back_populates="applications", foreign_keys=[author_id])
    files: Mapped[list["ApplicationFile"]] = relationship(
        "ApplicationFile", back_populates="application", cascade="all, delete-orphan"
    )
    assignments: Mapped[list["CommissionAssignment"]] = relationship(
        "CommissionAssignment", back_populates="application", cascade="all, delete-orphan"
    )
    reviews: Mapped[list["ExpertReview"]] = relationship(
        "ExpertReview", back_populates="application", cascade="all, delete-orphan"
    )
    ai_highlights: Mapped[list["AIHighlight"]] = relationship(
        "AIHighlight", back_populates="application", cascade="all, delete-orphan"
    )


class ApplicationFile(Base):
    __tablename__ = "application_files"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    application_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("applications.id", ondelete="CASCADE"), nullable=False, index=True
    )
    file_kind: Mapped[str] = mapped_column(String(64), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(128), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    uploaded_by: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False)
    signed_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    signed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    extracted_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    application: Mapped["Application"] = relationship("Application", back_populates="files")


class CommissionAssignment(Base):
    __tablename__ = "commission_assignments"
    __table_args__ = (
        UniqueConstraint("application_id", "expert_id", name="uq_app_expert_assignment"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    application_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("applications.id", ondelete="CASCADE"), nullable=False, index=True
    )
    expert_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    role_in_commission: Mapped[str] = mapped_column(String(32), default="member", nullable=False)
    replaced_expert_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True)
    assignment_reason: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    application: Mapped["Application"] = relationship("Application", back_populates="assignments")
    expert: Mapped["User"] = relationship("User", foreign_keys=[expert_id])
    replaced_expert: Mapped["User | None"] = relationship("User", foreign_keys=[replaced_expert_id])


class ExpertReview(Base):
    __tablename__ = "expert_reviews"
    __table_args__ = (
        UniqueConstraint("application_id", "expert_id", name="uq_app_expert_review"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    application_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("applications.id", ondelete="CASCADE"), nullable=False, index=True
    )
    expert_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    checkboxes_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    motivated_opinion: Mapped[str] = mapped_column(Text, default="", nullable=False)
    decision: Mapped[str] = mapped_column(String(32), default="approve", nullable=False)
    signed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    application: Mapped["Application"] = relationship("Application", back_populates="reviews")
    expert: Mapped["User"] = relationship("User", foreign_keys=[expert_id])


class AIHighlight(Base):
    __tablename__ = "ai_highlights"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    application_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("applications.id", ondelete="CASCADE"), nullable=False, index=True
    )
    file_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("application_files.id", ondelete="CASCADE"), nullable=True
    )
    category: Mapped[str] = mapped_column(String(64), nullable=False)
    severity: Mapped[str] = mapped_column(String(32), nullable=False)
    fragment: Mapped[str] = mapped_column(Text, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    provider: Mapped[str] = mapped_column(String(64), default="local", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    application: Mapped["Application"] = relationship("Application", back_populates="ai_highlights")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    user_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    user_login: Mapped[str] = mapped_column(String(255), default="system", nullable=False)
    user_role: Mapped[str] = mapped_column(String(32), default="system", nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    details_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    prev_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    entry_hash: Mapped[str] = mapped_column(String(64), nullable=False)

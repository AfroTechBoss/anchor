"""SQLAlchemy models. Types are portable (PostgreSQL in deployment, SQLite in unit tests)."""

import enum
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    event,
)
from sqlalchemy.dialects.postgresql import INET, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base

JSONType = JSON().with_variant(JSONB(), "postgresql")
IPType = String(45).with_variant(INET(), "postgresql")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _pk() -> Mapped[uuid.UUID]:
    return mapped_column(Uuid, primary_key=True, default=uuid.uuid4)


def _ts(nullable: bool = False, default=utcnow) -> Mapped:
    return mapped_column(DateTime(timezone=True), nullable=nullable, default=default if not nullable else None)


# ---------------------------------------------------------------- enums


class RoleName(str, enum.Enum):
    SUPER_ADMIN = "super_admin"
    INVESTIGATOR = "investigator"
    ANALYST = "analyst"
    AUDITOR = "auditor"


ROLE_DESCRIPTIONS = {
    RoleName.SUPER_ADMIN: "Full system administration",
    RoleName.INVESTIGATOR: "Manage assigned investigations",
    RoleName.ANALYST: "Review assigned evidence",
    RoleName.AUDITOR: "Read-only access to audit records",
}


class InvestigationStatus(str, enum.Enum):
    DRAFT = "draft"
    PENDING_AUTHORIZATION = "pending_authorization"
    ACTIVE = "active"
    SUSPENDED = "suspended"
    COMPLETED = "completed"
    ARCHIVED = "archived"


class SessionStatus(str, enum.Enum):
    PENDING_CONSENT = "pending_consent"
    ACTIVE = "active"
    TERMINATED = "terminated"
    EXPIRED = "expired"


class Capability(str, enum.Enum):
    GEOLOCATION = "geolocation"
    MICROPHONE = "microphone"
    CAMERA = "camera"
    NETWORK_DIAGNOSTICS = "network_diagnostics"


class EvidenceType(str, enum.Enum):
    AUDIO = "audio"
    IMAGE = "image"
    VIDEO = "video"
    DOCUMENT = "document"


class EvidenceStatus(str, enum.Enum):
    REGISTERED = "registered"
    ARCHIVED = "archived"
    DISPOSED = "disposed"


# ---------------------------------------------------------------- identity


class Role(Base):
    __tablename__ = "roles"
    id: Mapped[uuid.UUID] = _pk()
    name: Mapped[str] = mapped_column(String(50), unique=True)
    description: Mapped[str | None] = mapped_column(Text)


class UserRole(Base):
    __tablename__ = "user_roles"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    role_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True)
    granted_at: Mapped[datetime] = _ts()


class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = _pk()
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    full_name: Mapped[str | None] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Bumped on logout / password change: every token issued before is rejected.
    token_version: Mapped[int] = mapped_column(Integer, default=0)
    failed_login_count: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = _ts(nullable=True)
    last_login_at: Mapped[datetime | None] = _ts(nullable=True)
    created_at: Mapped[datetime] = _ts()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    roles: Mapped[list[Role]] = relationship(secondary="user_roles", lazy="selectin")

    @property
    def role_names(self) -> set[str]:
        return {r.name for r in self.roles}

    def has_role(self, *names: RoleName) -> bool:
        return bool(self.role_names & {n.value for n in names})


# ---------------------------------------------------------------- investigations


class Investigation(Base):
    __tablename__ = "investigations"
    id: Mapped[uuid.UUID] = _pk()
    reference: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    authorization_basis: Mapped[str | None] = mapped_column(Text)
    # Organization / operator identity shown to participants on the portal.
    operator_name: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(32), default=InvestigationStatus.DRAFT.value, index=True)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    assigned_investigator_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    retention_deadline: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = _ts()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    activated_at: Mapped[datetime | None] = _ts(nullable=True)
    closed_at: Mapped[datetime | None] = _ts(nullable=True)


class InvestigationAssignment(Base):
    __tablename__ = "investigation_assignments"
    __table_args__ = (UniqueConstraint("investigation_id", "user_id"),)
    id: Mapped[uuid.UUID] = _pk()
    investigation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("investigations.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    assigned_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    assigned_at: Mapped[datetime] = _ts()


# ---------------------------------------------------------------- participant sessions


class ParticipantSession(Base):
    __tablename__ = "participant_sessions"
    id: Mapped[uuid.UUID] = _pk()
    investigation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("investigations.id"), index=True)
    participant_reference: Mapped[str] = mapped_column(String(100))
    # SHA-256 of the one-time participant access token; the token itself is never stored.
    access_token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    status: Mapped[str] = mapped_column(String(32), default=SessionStatus.PENDING_CONSENT.value, index=True)
    location_interval_seconds: Mapped[int] = mapped_column(Integer, default=60)
    camera_interval_seconds: Mapped[int | None] = mapped_column(Integer)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = _ts()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = _ts(nullable=True)
    last_activity_at: Mapped[datetime | None] = _ts(nullable=True)
    terminated_at: Mapped[datetime | None] = _ts(nullable=True)
    termination_reason: Mapped[str | None] = mapped_column(String(200))
    user_agent: Mapped[str | None] = mapped_column(String(512))

    consents: Mapped[list["ConsentRecord"]] = relationship(lazy="selectin", order_by="ConsentRecord.recorded_at")


class ConsentRecord(Base):
    __tablename__ = "consent_records"
    id: Mapped[uuid.UUID] = _pk()
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("participant_sessions.id", ondelete="CASCADE"), index=True)
    capability: Mapped[str] = mapped_column(String(50))
    granted: Mapped[bool] = mapped_column(Boolean)
    consent_version: Mapped[str] = mapped_column(String(20))
    recorded_at: Mapped[datetime] = _ts()
    withdrawn_at: Mapped[datetime | None] = _ts(nullable=True)


class LocationObservation(Base):
    __tablename__ = "location_observations"
    id: Mapped[uuid.UUID] = _pk()
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("participant_sessions.id"), index=True)
    investigation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("investigations.id"), index=True)
    latitude: Mapped[Decimal] = mapped_column(Numeric(9, 6))
    longitude: Mapped[Decimal] = mapped_column(Numeric(9, 6))
    accuracy: Mapped[float] = mapped_column(Float)
    altitude: Mapped[float | None] = mapped_column(Float)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = _ts()


# ---------------------------------------------------------------- evidence


class Evidence(Base):
    __tablename__ = "evidence"
    __table_args__ = (UniqueConstraint("session_id", "client_upload_id", name="uq_evidence_client_upload"),)
    id: Mapped[uuid.UUID] = _pk()
    investigation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("investigations.id"), index=True)
    session_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("participant_sessions.id"), index=True)
    evidence_type: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default=EvidenceStatus.REGISTERED.value)
    original_filename: Mapped[str] = mapped_column(String(255))
    storage_key: Mapped[str] = mapped_column(Text, unique=True)
    mime_type: Mapped[str] = mapped_column(String(100))
    file_size: Mapped[int] = mapped_column(BigInteger)
    sha256_hash: Mapped[str] = mapped_column(String(64))
    duration_seconds: Mapped[float | None] = mapped_column(Float)
    camera_facing: Mapped[str | None] = mapped_column(String(20))
    # Idempotency key supplied by the uploading client, so retries don't register duplicates.
    client_upload_id: Mapped[str | None] = mapped_column(String(64))
    acquired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    registered_at: Mapped[datetime] = _ts()
    acquired_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    last_verified_at: Mapped[datetime | None] = _ts(nullable=True)
    last_verification_ok: Mapped[bool | None] = mapped_column(Boolean)


class EvidenceCustodyEvent(Base):
    __tablename__ = "evidence_custody_events"
    id: Mapped[uuid.UUID] = _pk()
    evidence_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("evidence.id"), index=True)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    actor_label: Mapped[str] = mapped_column(String(200))
    action: Mapped[str] = mapped_column(String(50))
    details: Mapped[dict] = mapped_column(JSONType, default=dict)
    previous_event_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("evidence_custody_events.id"))
    occurred_at: Mapped[datetime] = _ts()


# ---------------------------------------------------------------- diagnostics & audit


class NetworkDiagnostic(Base):
    __tablename__ = "network_diagnostics"
    id: Mapped[uuid.UUID] = _pk()
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("participant_sessions.id"), index=True)
    investigation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("investigations.id"), index=True)
    kind: Mapped[str] = mapped_column(String(30))  # http | websocket | upload
    endpoint: Mapped[str] = mapped_column(Text)
    method: Mapped[str | None] = mapped_column(String(10))
    status_code: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[float | None] = mapped_column(Float)
    outcome: Mapped[str] = mapped_column(String(30))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = _ts()


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[uuid.UUID] = _pk()
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), index=True)
    actor_type: Mapped[str] = mapped_column(String(20))  # user | participant | system
    actor_label: Mapped[str | None] = mapped_column(String(320))
    investigation_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("investigations.id"), index=True)
    session_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("participant_sessions.id"))
    event_type: Mapped[str] = mapped_column(String(80), index=True)
    event_data: Mapped[dict] = mapped_column(JSONType, default=dict)
    ip_address: Mapped[str | None] = mapped_column(IPType)
    request_id: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = _ts()


# ---------------------------------------------------------------- append-only guards

def _forbid_mutation(mapper, connection, target):  # noqa: ARG001
    raise RuntimeError(f"{type(target).__name__} records are append-only")


for _model in (AuditEvent, EvidenceCustodyEvent):
    event.listen(_model, "before_update", _forbid_mutation)
    event.listen(_model, "before_delete", _forbid_mutation)

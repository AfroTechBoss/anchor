import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import Capability, EvidenceType, InvestigationStatus


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- auth


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=12, max_length=256)
    full_name: str | None = Field(default=None, max_length=200)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class UserOut(ORM):
    id: uuid.UUID
    email: str
    full_name: str | None
    is_active: bool
    roles: list[str]
    created_at: datetime


class UserCreate(RegisterRequest):
    roles: list[str] = Field(default_factory=lambda: ["investigator"])


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=200)
    is_active: bool | None = None
    roles: list[str] | None = None
    password: str | None = Field(default=None, min_length=12, max_length=256)


class AssignmentOut(BaseModel):
    user_id: uuid.UUID
    email: str
    full_name: str | None
    assigned_at: datetime


# ---------------------------------------------------------------- investigations


class InvestigationCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str | None = Field(default=None, max_length=10_000)
    authorization_basis: str | None = Field(default=None, max_length=10_000)
    operator_name: str | None = Field(default=None, max_length=200)
    retention_deadline: date | None = None
    assigned_investigator_id: uuid.UUID | None = None


class InvestigationUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    description: str | None = Field(default=None, max_length=10_000)
    authorization_basis: str | None = Field(default=None, max_length=10_000)
    operator_name: str | None = Field(default=None, max_length=200)
    retention_deadline: date | None = None
    assigned_investigator_id: uuid.UUID | None = None


class StatusChange(BaseModel):
    status: InvestigationStatus
    note: str | None = Field(default=None, max_length=1000)


class AssignmentCreate(BaseModel):
    user_id: uuid.UUID


class InvestigationOut(ORM):
    id: uuid.UUID
    reference: str
    title: str
    description: str | None
    authorization_basis: str | None
    operator_name: str | None
    status: str
    created_by: uuid.UUID
    assigned_investigator_id: uuid.UUID | None
    retention_deadline: date | None
    created_at: datetime
    activated_at: datetime | None
    closed_at: datetime | None


# ---------------------------------------------------------------- sessions & consent


class SessionCreate(BaseModel):
    investigation_id: uuid.UUID
    participant_reference: str = Field(min_length=1, max_length=100)
    location_interval_seconds: int = Field(default=60, ge=10, le=3600)
    camera_interval_seconds: int | None = Field(default=None, ge=20, le=3600)
    ttl_hours: int | None = Field(default=None, ge=1, le=168)


class ConsentOut(ORM):
    capability: str
    granted: bool
    consent_version: str
    recorded_at: datetime
    withdrawn_at: datetime | None


class SessionOut(ORM):
    id: uuid.UUID
    investigation_id: uuid.UUID
    participant_reference: str
    status: str
    location_interval_seconds: int
    camera_interval_seconds: int | None
    created_at: datetime
    expires_at: datetime
    started_at: datetime | None
    last_activity_at: datetime | None
    terminated_at: datetime | None
    termination_reason: str | None
    authorized_capabilities: list[str] = []
    consents: list[ConsentOut] = []


class SessionCreated(SessionOut):
    # Returned exactly once; only its hash is stored.
    access_token: str
    portal_path: str


class PortalInfo(BaseModel):
    """What a participant sees before consenting."""

    session_id: uuid.UUID
    status: str
    investigation_reference: str
    investigation_title: str
    investigation_purpose: str | None
    operator_name: str | None
    authorization_basis: str | None
    requested_capabilities: list[str]
    location_interval_seconds: int
    camera_interval_seconds: int | None
    expires_at: datetime
    consent_version: str
    authorized_capabilities: list[str]
    max_audio_seconds: int
    max_upload_mb: int


class ConsentRequest(BaseModel):
    permissions: dict[Capability, bool]
    consent_version: str = Field(min_length=1, max_length=20)


class WithdrawRequest(BaseModel):
    capability: Capability


class SessionStatusOut(BaseModel):
    session_id: uuid.UUID
    status: str
    authorized_capabilities: list[str]
    started_at: datetime | None
    last_activity_at: datetime | None
    expires_at: datetime
    terminated: bool
    terminated_at: datetime | None
    termination_reason: str | None
    investigation_active: bool


class TerminateRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=200)


# ---------------------------------------------------------------- location


class LocationIn(BaseModel):
    latitude: Decimal = Field(ge=-90, le=90)
    longitude: Decimal = Field(ge=-180, le=180)
    accuracy: float = Field(gt=0, le=1_000_000)
    altitude: float | None = None
    captured_at: datetime

    @field_validator("captured_at")
    @classmethod
    def _sane_time(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        now = datetime.now(timezone.utc)
        if (v - now).total_seconds() > 300:
            raise ValueError("captured_at is in the future")
        if (now - v).total_seconds() > 7 * 24 * 3600:
            raise ValueError("captured_at is too old")
        return v


class LocationAck(BaseModel):
    success: bool = True
    observation_id: uuid.UUID
    received_at: datetime


class LocationOut(ORM):
    id: uuid.UUID
    session_id: uuid.UUID
    latitude: float
    longitude: float
    accuracy: float
    altitude: float | None
    captured_at: datetime
    received_at: datetime


# ---------------------------------------------------------------- evidence


class EvidenceOut(ORM):
    id: uuid.UUID
    investigation_id: uuid.UUID
    session_id: uuid.UUID | None
    evidence_type: str
    status: str
    original_filename: str
    mime_type: str
    file_size: int
    sha256_hash: str
    duration_seconds: float | None
    camera_facing: str | None
    acquired_at: datetime
    registered_at: datetime
    acquired_by: uuid.UUID | None
    last_verified_at: datetime | None
    last_verification_ok: bool | None


class CustodyEventOut(ORM):
    id: uuid.UUID
    evidence_id: uuid.UUID
    actor_id: uuid.UUID | None
    actor_label: str
    action: str
    details: dict
    previous_event_id: uuid.UUID | None
    occurred_at: datetime


class VerifyResult(BaseModel):
    evidence_id: uuid.UUID
    algorithm: str = "SHA-256"
    reference_hash: str
    computed_hash: str | None
    integrity_verified: bool
    verified_at: datetime


class EvidenceArchive(BaseModel):
    note: str | None = Field(default=None, max_length=1000)


# ---------------------------------------------------------------- diagnostics


class DiagnosticIn(BaseModel):
    kind: str = Field(pattern="^(http|websocket|upload)$")
    endpoint: str = Field(min_length=1, max_length=500)
    method: str | None = Field(default=None, pattern="^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$")
    status_code: int | None = Field(default=None, ge=0, le=599)
    duration_ms: float | None = Field(default=None, ge=0, le=600_000)
    outcome: str = Field(pattern="^(ok|http_error|network_failure|upload_failure|ws_open|ws_closed|ws_error)$")
    recorded_at: datetime


class DiagnosticBatch(BaseModel):
    records: list[DiagnosticIn] = Field(min_length=1, max_length=200)


class DiagnosticOut(ORM):
    id: uuid.UUID
    session_id: uuid.UUID
    kind: str
    endpoint: str
    method: str | None
    status_code: int | None
    duration_ms: float | None
    outcome: str
    recorded_at: datetime


# ---------------------------------------------------------------- audit


class AuditOut(ORM):
    id: uuid.UUID
    actor_id: uuid.UUID | None
    actor_type: str
    actor_label: str | None
    investigation_id: uuid.UUID | None
    session_id: uuid.UUID | None
    event_type: str
    event_data: dict
    ip_address: str | None
    request_id: str | None
    created_at: datetime

    @field_validator("ip_address", mode="before")
    @classmethod
    def _ip_str(cls, v):
        return None if v is None else str(v)


class Overview(BaseModel):
    total_investigations: int
    active_investigations: int
    active_sessions: int
    evidence_records: int
    integrity_failures: int
    recent_activity: list[AuditOut]

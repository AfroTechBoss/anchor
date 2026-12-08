"""Participant sessions: creation by investigators, consent / withdrawal / termination by participants."""

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, Request
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.api.deps import (
    CONSOLE_ROLES,
    WRITE_ROLES,
    ParticipantContext,
    active_consent,
    bearer,
    load_investigation,
    load_session_for_user,
    participant_context,
    require_roles,
    resolve_participant,
    user_from_token,
)
from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError
from app.models import (
    Capability,
    ConsentRecord,
    InvestigationStatus,
    ParticipantSession,
    SessionStatus,
    User,
)
from app.schemas import (
    ConsentRequest,
    PortalInfo,
    SessionCreate,
    SessionCreated,
    SessionOut,
    SessionStatusOut,
    TerminateRequest,
    WithdrawRequest,
)
from app.security import hash_participant_token, new_participant_token
from app.services import audit
from app.services.ratelimit import key_for, participant_limiter
from app.services.realtime import hub, notify, session_channel
from app.services.sessions import (
    LIVE_STATUSES,
    announce_termination,
    authorized_capabilities,
    session_out,
    status_out,
    terminate,
    touch,
)

router = APIRouter(prefix="/sessions", tags=["sessions"])

INV_ACTIVE = InvestigationStatus.ACTIVE.value


def _limit(request: Request, session_id: uuid.UUID) -> None:
    participant_limiter.hit(key_for(request, f"session:{session_id}"))


def _requested_capabilities(s: ParticipantSession) -> list[str]:
    caps = [Capability.GEOLOCATION.value, Capability.MICROPHONE.value, Capability.CAMERA.value,
            Capability.NETWORK_DIAGNOSTICS.value]
    return caps


@router.post("", response_model=SessionCreated, status_code=201)
def create_session(
    body: SessionCreate, request: Request,
    user: User = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db),
):
    inv = load_investigation(db, user, body.investigation_id, write=True)
    if inv.status != INV_ACTIVE:
        raise AppError(409, "Participant sessions can only be created for an active investigation",
                       code="INVESTIGATION_INACTIVE")
    settings = get_settings()
    token = new_participant_token()
    ttl = body.ttl_hours or settings.PARTICIPANT_SESSION_TTL_HOURS
    s = ParticipantSession(
        investigation_id=inv.id,
        participant_reference=body.participant_reference,
        access_token_hash=hash_participant_token(token),
        status=SessionStatus.PENDING_CONSENT.value,
        location_interval_seconds=max(body.location_interval_seconds, settings.MIN_LOCATION_INTERVAL_SECONDS),
        camera_interval_seconds=body.camera_interval_seconds,
        created_by=user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=ttl),
    )
    db.add(s)
    db.flush()
    audit.record(db, "session.created", request=request, user=user, investigation_id=inv.id, session_id=s.id,
                 data={"participant_reference": s.participant_reference, "ttl_hours": ttl})
    db.commit()
    db.refresh(s)
    notify(inv.id, "session.created", session_id=s.id)
    out = session_out(s)
    return SessionCreated(**out.model_dump(), access_token=token, portal_path=f"/portal/{s.id}#t={token}")


@router.get("/{session_id}", response_model=SessionOut)
def get_session(session_id: uuid.UUID, request: Request,
                user: User = Depends(require_roles(*CONSOLE_ROLES)), db: Session = Depends(get_db)):
    s, _ = load_session_for_user(db, user, session_id, request)
    return session_out(s)


@router.get("/{session_id}/portal", response_model=PortalInfo)
def portal_info(session_id: uuid.UUID, request: Request, ctx: ParticipantContext = Depends(participant_context)):
    _limit(request, session_id)
    s, inv = ctx.session, ctx.investigation
    settings = get_settings()
    return PortalInfo(
        session_id=s.id,
        status=s.status,
        investigation_reference=inv.reference,
        investigation_title=inv.title,
        investigation_purpose=inv.description,
        operator_name=inv.operator_name,
        authorization_basis=inv.authorization_basis,
        requested_capabilities=_requested_capabilities(s),
        location_interval_seconds=s.location_interval_seconds,
        camera_interval_seconds=s.camera_interval_seconds,
        expires_at=s.expires_at,
        consent_version=settings.CONSENT_VERSION,
        authorized_capabilities=authorized_capabilities(s),
        max_audio_seconds=settings.MAX_AUDIO_SECONDS,
        max_upload_mb=settings.MAX_UPLOAD_SIZE_MB,
    )


@router.get("/{session_id}/status", response_model=SessionStatusOut)
def session_status(
    session_id: uuid.UUID, request: Request,
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
):
    """Readable by the participant (session token) or an investigator with access (bearer)."""
    if x_session_token:
        _limit(request, session_id)
        ctx = resolve_participant(db, session_id, x_session_token, request)
        s, inv = ctx.session, ctx.investigation
    elif creds:
        user = user_from_token(db, creds.credentials)
        s, inv = load_session_for_user(db, user, session_id, request)
    else:
        raise AppError(401, "Authentication required")
    return status_out(s, inv.status == INV_ACTIVE)


@router.post("/{session_id}/consent", response_model=SessionStatusOut)
def record_consent(
    session_id: uuid.UUID, body: ConsentRequest, request: Request,
    ctx: ParticipantContext = Depends(participant_context), db: Session = Depends(get_db),
):
    _limit(request, session_id)
    s, inv = ctx.session, ctx.investigation
    if s.status not in LIVE_STATUSES:
        raise AppError(403, f"Session is {s.status}; consent cannot be recorded", code="SESSION_INACTIVE")
    if inv.status != INV_ACTIVE:
        raise AppError(403, "Investigation is not active", code="INVESTIGATION_INACTIVE")
    version = get_settings().CONSENT_VERSION
    if body.consent_version != version:
        raise AppError(409, f"Consent must be given against disclosure version {version}; reload the page",
                       code="CONSENT_VERSION_MISMATCH")
    if not body.permissions:
        raise AppError(422, "No permissions were provided")

    now = datetime.now(timezone.utc)
    # A fresh decision supersedes any earlier standing consent for the same capability.
    for c in s.consents:
        if c.capability in {cap.value for cap in body.permissions} and c.granted and c.withdrawn_at is None:
            c.withdrawn_at = now
    for cap, granted in body.permissions.items():
        db.add(ConsentRecord(session_id=s.id, capability=cap.value, granted=bool(granted),
                             consent_version=version, recorded_at=now))
    granted_caps = sorted(c.value for c, g in body.permissions.items() if g)
    if granted_caps and s.status == SessionStatus.PENDING_CONSENT.value:
        s.status = SessionStatus.ACTIVE.value
        s.started_at = now
    s.user_agent = (request.headers.get("user-agent") or "")[:512] or None
    touch(s)
    audit.record(db, "consent.recorded", request=request, actor_type="participant", actor_label="participant",
                 investigation_id=inv.id, session_id=s.id,
                 data={"consent_version": version,
                       "decisions": {c.value: bool(g) for c, g in body.permissions.items()}})
    db.commit()
    db.refresh(s)
    notify(inv.id, "consent.recorded", session_id=s.id, granted=granted_caps, status=s.status)
    return status_out(s, True)


@router.post("/{session_id}/withdraw", response_model=SessionStatusOut)
def withdraw_consent(
    session_id: uuid.UUID, body: WithdrawRequest, request: Request,
    ctx: ParticipantContext = Depends(participant_context), db: Session = Depends(get_db),
):
    """Withdrawal is always accepted for a live session, whatever the investigation's state."""
    _limit(request, session_id)
    s, inv = ctx.session, ctx.investigation
    c = active_consent(s, body.capability)
    if c is not None:
        c.withdrawn_at = datetime.now(timezone.utc)
        touch(s)
        audit.record(db, "consent.withdrawn", request=request, actor_type="participant", actor_label="participant",
                     investigation_id=inv.id, session_id=s.id, data={"capability": body.capability.value})
        db.commit()
        db.refresh(s)
        hub.publish(session_channel(s.id), "consent.withdrawn", {"capability": body.capability.value})
        notify(inv.id, "consent.withdrawn", session_id=s.id, capability=body.capability.value)
    return status_out(s, inv.status == INV_ACTIVE)


@router.post("/{session_id}/terminate", response_model=SessionStatusOut)
def terminate_session(
    session_id: uuid.UUID, request: Request, body: TerminateRequest | None = None,
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
):
    """Either party may end a session: the participant with their token, an investigator with write access."""
    reason = (body.reason if body else None) or None
    if x_session_token:
        _limit(request, session_id)
        ctx = resolve_participant(db, session_id, x_session_token, request)
        s, inv = ctx.session, ctx.investigation
        changed = terminate(db, s, reason=reason or "ended by participant", request=request,
                            actor_type="participant")
    elif creds:
        user = user_from_token(db, creds.credentials)
        if not user.has_role(*WRITE_ROLES):
            raise AppError(403, "Insufficient permissions")
        s, inv = load_session_for_user(db, user, session_id, request, write=True)
        changed = terminate(db, s, reason=reason or "ended by investigator", request=request, user=user)
    else:
        raise AppError(401, "Authentication required")
    if changed:
        db.commit()
        db.refresh(s)
        announce_termination(s)
    return status_out(s, inv.status == INV_ACTIVE)

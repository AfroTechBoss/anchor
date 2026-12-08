"""Request dependencies: investigator authentication, RBAC, participant session binding."""

import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

import jwt
from fastapi import Depends, Header, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.errors import AppError
from app.models import (
    Capability,
    ConsentRecord,
    Investigation,
    InvestigationAssignment,
    InvestigationStatus,
    ParticipantSession,
    RoleName,
    SessionStatus,
    User,
)
from app.security import decode_access_token, tokens_match
from app.services import audit

bearer = HTTPBearer(auto_error=False)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ---------------------------------------------------------------- investigators


def user_from_token(db: Session, token: str) -> User:
    try:
        payload = decode_access_token(token)
        user_id = uuid.UUID(payload["sub"])
    except (jwt.PyJWTError, ValueError, KeyError):
        raise AppError(401, "Invalid or expired access token")
    user = db.get(User, user_id)
    if not user or not user.is_active or payload.get("ver") != user.token_version:
        raise AppError(401, "Invalid or expired access token")
    return user


def optional_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User | None:
    if creds is None:
        return None
    return user_from_token(db, creds.credentials)


def current_user(user: User | None = Depends(optional_user)) -> User:
    if user is None:
        raise AppError(401, "Authentication required")
    return user


def require_roles(*roles: RoleName):
    def _dep(user: User = Depends(current_user)) -> User:
        if not user.has_role(*roles):
            raise AppError(403, "Insufficient permissions")
        return user

    return _dep


CONSOLE_ROLES = (RoleName.SUPER_ADMIN, RoleName.INVESTIGATOR, RoleName.ANALYST)
WRITE_ROLES = (RoleName.SUPER_ADMIN, RoleName.INVESTIGATOR)


def accessible_investigations_clause(user: User):
    """SQL filter for investigations this user may see. None means unrestricted."""
    if user.has_role(RoleName.SUPER_ADMIN):
        return None
    assigned = select(InvestigationAssignment.investigation_id).where(InvestigationAssignment.user_id == user.id)
    conditions = [Investigation.id.in_(assigned)]
    if user.has_role(RoleName.INVESTIGATOR):
        conditions += [Investigation.created_by == user.id, Investigation.assigned_investigator_id == user.id]
    return or_(*conditions)


def load_investigation(db: Session, user: User, investigation_id: uuid.UUID, *, write: bool = False) -> Investigation:
    """Fetch an investigation the user may access. 404 (not 403) for ones they can't see."""
    if not user.has_role(*CONSOLE_ROLES):
        raise AppError(403, "Insufficient permissions")
    if write and not user.has_role(*WRITE_ROLES):
        raise AppError(403, "Insufficient permissions")
    stmt = select(Investigation).where(Investigation.id == investigation_id)
    clause = accessible_investigations_clause(user)
    if clause is not None:
        stmt = stmt.where(clause)
    inv = db.scalars(stmt).first()
    if inv is None:
        raise AppError(404, "Investigation not found")
    return inv


# ---------------------------------------------------------------- participants


@dataclass
class ParticipantContext:
    session: ParticipantSession
    investigation: Investigation


def _expire_if_needed(db: Session, s: ParticipantSession, request: Request | None) -> None:
    if s.status in (SessionStatus.PENDING_CONSENT.value, SessionStatus.ACTIVE.value) and _as_utc(
        s.expires_at
    ) <= datetime.now(timezone.utc):
        s.status = SessionStatus.EXPIRED.value
        s.terminated_at = datetime.now(timezone.utc)
        s.termination_reason = "expired"
        audit.record(db, "session.expired", request=request, investigation_id=s.investigation_id, session_id=s.id)
        db.commit()


def resolve_participant(db: Session, session_id: uuid.UUID, token: str | None, request: Request | None) -> ParticipantContext:
    if not token:
        raise AppError(401, "Session token required")
    s = db.get(ParticipantSession, session_id)
    # Same response for unknown session and wrong token: don't reveal which ids exist.
    if s is None or not tokens_match(token, s.access_token_hash):
        raise AppError(401, "Invalid session reference or token")
    _expire_if_needed(db, s, request)
    inv = db.get(Investigation, s.investigation_id)
    return ParticipantContext(session=s, investigation=inv)


def participant_context(
    session_id: uuid.UUID,
    request: Request,
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    db: Session = Depends(get_db),
) -> ParticipantContext:
    return resolve_participant(db, session_id, x_session_token, request)


def load_session_for_user(
    db: Session, user: User, session_id: uuid.UUID, request: Request | None = None, *, write: bool = False
) -> tuple[ParticipantSession, Investigation]:
    s = db.get(ParticipantSession, session_id)
    if s is None:
        raise AppError(404, "Session not found")
    try:
        inv = load_investigation(db, user, s.investigation_id, write=write)
    except AppError as e:
        if e.status_code == 404:
            raise AppError(404, "Session not found")
        raise
    _expire_if_needed(db, s, request)
    return s, inv


def active_consent(session: ParticipantSession, capability: Capability) -> ConsentRecord | None:
    for c in reversed(session.consents):
        if c.capability == capability.value:
            return c if c.granted and c.withdrawn_at is None else None
    return None


def require_acquisition(ctx: ParticipantContext, capability: Capability) -> None:
    """Gate for every acquisition submission: live session, active investigation, standing consent."""
    if ctx.session.status != SessionStatus.ACTIVE.value:
        raise AppError(403, f"Session is {ctx.session.status}; submissions are not accepted", code="SESSION_INACTIVE")
    if ctx.investigation.status != InvestigationStatus.ACTIVE.value:
        raise AppError(403, "Investigation is not active", code="INVESTIGATION_INACTIVE")
    if active_consent(ctx.session, capability) is None:
        raise AppError(403, f"No active consent for {capability.value}", code="CONSENT_REQUIRED")

"""Participant session lifecycle helpers shared by several routers."""

from datetime import datetime, timezone

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import active_consent
from app.models import Capability, ParticipantSession, SessionStatus, User
from app.schemas import SessionOut, SessionStatusOut
from app.services import audit
from app.services.realtime import hub, notify, session_channel

LIVE_STATUSES = (SessionStatus.PENDING_CONSENT.value, SessionStatus.ACTIVE.value)


def authorized_capabilities(s: ParticipantSession) -> list[str]:
    if s.status != SessionStatus.ACTIVE.value:
        return []
    return [c.value for c in Capability if active_consent(s, c) is not None]


def session_out(s: ParticipantSession) -> SessionOut:
    out = SessionOut.model_validate(s)
    out.authorized_capabilities = authorized_capabilities(s)
    return out


def status_out(s: ParticipantSession, investigation_active: bool) -> SessionStatusOut:
    return SessionStatusOut(
        session_id=s.id,
        status=s.status,
        authorized_capabilities=authorized_capabilities(s),
        started_at=s.started_at,
        last_activity_at=s.last_activity_at,
        expires_at=s.expires_at,
        terminated=s.status not in LIVE_STATUSES,
        terminated_at=s.terminated_at,
        termination_reason=s.termination_reason,
        investigation_active=investigation_active,
    )


def touch(s: ParticipantSession) -> None:
    s.last_activity_at = datetime.now(timezone.utc)


def terminate(
    db: Session,
    s: ParticipantSession,
    *,
    reason: str,
    request: Request | None,
    user: User | None = None,
    actor_type: str | None = None,
) -> bool:
    """Terminate a live session. Returns False if it was already over. Caller commits."""
    if s.status not in LIVE_STATUSES:
        return False
    s.status = SessionStatus.TERMINATED.value
    s.terminated_at = datetime.now(timezone.utc)
    s.termination_reason = reason[:200]
    audit.record(
        db,
        "session.terminated",
        request=request,
        user=user,
        actor_type=actor_type,
        actor_label=None if user else ("participant" if actor_type == "participant" else None),
        investigation_id=s.investigation_id,
        session_id=s.id,
        data={"reason": s.termination_reason},
    )
    return True


def announce_termination(s: ParticipantSession) -> None:
    """Tell the participant's portal to stop acquisition now, and the console to refresh."""
    hub.publish(session_channel(s.id), "session.terminated", {"reason": s.termination_reason})
    notify(s.investigation_id, "session.terminated", session_id=s.id, reason=s.termination_reason)


def live_sessions(db: Session, investigation_id) -> list[ParticipantSession]:
    return list(
        db.scalars(
            select(ParticipantSession).where(
                ParticipantSession.investigation_id == investigation_id,
                ParticipantSession.status.in_(LIVE_STATUSES),
            )
        )
    )

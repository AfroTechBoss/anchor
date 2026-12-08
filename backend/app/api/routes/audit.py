"""Read-only access to the append-only audit trail, plus the console overview."""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import CONSOLE_ROLES, accessible_investigations_clause, current_user, load_investigation, require_roles
from app.core.db import get_db
from app.core.errors import AppError
from app.models import AuditEvent, Evidence, Investigation, InvestigationStatus, ParticipantSession, RoleName, SessionStatus, User
from app.schemas import AuditOut, Overview

router = APIRouter(tags=["audit"])


@router.get("/audit/events", response_model=list[AuditOut])
def audit_events(
    event_type: str | None = None, investigation_id: uuid.UUID | None = None, actor_id: uuid.UUID | None = None,
    since: datetime | None = None, until: datetime | None = None,
    limit: int = Query(100, ge=1, le=1000), offset: int = Query(0, ge=0),
    user: User = Depends(require_roles(RoleName.AUDITOR, RoleName.SUPER_ADMIN)), db: Session = Depends(get_db),
):
    q = select(AuditEvent)
    if event_type:
        q = q.where(AuditEvent.event_type.like(f"{event_type}%"))
    if investigation_id:
        q = q.where(AuditEvent.investigation_id == investigation_id)
    if actor_id:
        q = q.where(AuditEvent.actor_id == actor_id)
    if since:
        q = q.where(AuditEvent.created_at >= since)
    if until:
        q = q.where(AuditEvent.created_at <= until)
    rows = db.scalars(q.order_by(AuditEvent.created_at.desc()).offset(offset).limit(limit)).all()
    return [AuditOut.model_validate(r) for r in rows]


@router.get("/investigations/{investigation_id}/audit", response_model=list[AuditOut])
def investigation_audit(investigation_id: uuid.UUID, limit: int = Query(200, ge=1, le=2000),
                        user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.has_role(RoleName.AUDITOR, RoleName.SUPER_ADMIN):
        if db.get(Investigation, investigation_id) is None:
            raise AppError(404, "Investigation not found")
    else:
        load_investigation(db, user, investigation_id)
    rows = db.scalars(select(AuditEvent).where(AuditEvent.investigation_id == investigation_id)
                      .order_by(AuditEvent.created_at.desc()).limit(limit)).all()
    return [AuditOut.model_validate(r) for r in rows]


@router.get("/overview", response_model=Overview)
def overview(user: User = Depends(require_roles(*CONSOLE_ROLES, RoleName.AUDITOR)), db: Session = Depends(get_db)):
    clause = None if user.has_role(RoleName.AUDITOR) else accessible_investigations_clause(user)
    inv_ids = select(Investigation.id)
    if clause is not None:
        inv_ids = inv_ids.where(clause)
    count = lambda q: db.scalar(q) or 0  # noqa: E731
    recent = select(AuditEvent).where(AuditEvent.investigation_id.in_(inv_ids))
    return Overview(
        total_investigations=count(select(func.count()).select_from(inv_ids.subquery())),
        active_investigations=count(select(func.count()).select_from(
            inv_ids.where(Investigation.status == InvestigationStatus.ACTIVE.value).subquery())),
        active_sessions=count(select(func.count(ParticipantSession.id)).where(
            ParticipantSession.investigation_id.in_(inv_ids), ParticipantSession.status == SessionStatus.ACTIVE.value)),
        evidence_records=count(select(func.count(Evidence.id)).where(Evidence.investigation_id.in_(inv_ids))),
        integrity_failures=count(select(func.count(Evidence.id)).where(
            Evidence.investigation_id.in_(inv_ids), Evidence.last_verification_ok.is_(False))),
        recent_activity=[AuditOut.model_validate(r) for r in
                         db.scalars(recent.order_by(AuditEvent.created_at.desc()).limit(15)).all()],
    )

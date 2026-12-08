import secrets
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import (
    CONSOLE_ROLES,
    WRITE_ROLES,
    accessible_investigations_clause,
    load_investigation,
    require_roles,
)
from app.core.db import get_db
from app.core.errors import AppError
from app.models import (
    Investigation,
    InvestigationAssignment,
    InvestigationStatus,
    ParticipantSession,
    RoleName,
    User,
)
from app.schemas import (
    AssignmentCreate,
    AssignmentOut,
    InvestigationCreate,
    InvestigationOut,
    InvestigationUpdate,
    SessionOut,
    StatusChange,
)
from app.services import audit
from app.services.realtime import notify
from app.services.sessions import announce_termination, live_sessions, session_out, terminate

router = APIRouter(prefix="/investigations", tags=["investigations"])

S = InvestigationStatus
TRANSITIONS: dict[str, set[str]] = {
    S.DRAFT.value: {S.PENDING_AUTHORIZATION.value, S.ACTIVE.value},
    S.PENDING_AUTHORIZATION.value: {S.ACTIVE.value, S.DRAFT.value},
    S.ACTIVE.value: {S.SUSPENDED.value, S.COMPLETED.value},
    S.SUSPENDED.value: {S.ACTIVE.value, S.COMPLETED.value},
    S.COMPLETED.value: {S.ARCHIVED.value},
    S.ARCHIVED.value: set(),
}
CLOSED = {S.COMPLETED.value, S.ARCHIVED.value}


def _reference() -> str:
    return f"ANC-{datetime.now(timezone.utc):%Y}-{secrets.token_hex(3).upper()}"


def _check_investigator(db: Session, user_id: uuid.UUID | None) -> None:
    if user_id is None:
        return
    u = db.get(User, user_id)
    if u is None or not u.is_active or not u.has_role(RoleName.INVESTIGATOR, RoleName.SUPER_ADMIN):
        raise AppError(422, "Assigned investigator must be an active investigator account")


def _end_live_sessions(db: Session, inv: Investigation, request: Request, user: User, reason: str):
    ended = []
    for s in live_sessions(db, inv.id):
        if terminate(db, s, reason=reason, request=request, user=user):
            ended.append(s)
    return ended


@router.post("", response_model=InvestigationOut, status_code=201)
def create_investigation(
    body: InvestigationCreate, request: Request,
    user: User = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db),
):
    _check_investigator(db, body.assigned_investigator_id)
    for _ in range(5):
        inv = Investigation(reference=_reference(), created_by=user.id, **body.model_dump())
        db.add(inv)
        try:
            db.flush()
            break
        except IntegrityError:
            db.rollback()
    else:
        raise AppError(500, "Could not allocate a case reference")
    audit.record(db, "investigation.created", request=request, user=user, investigation_id=inv.id,
                 data={"reference": inv.reference})
    db.commit()
    return inv


@router.get("", response_model=list[InvestigationOut])
def list_investigations(
    status: InvestigationStatus | None = None,
    q: str | None = Query(default=None, max_length=100),
    user: User = Depends(require_roles(*CONSOLE_ROLES)), db: Session = Depends(get_db),
):
    stmt = select(Investigation).order_by(Investigation.created_at.desc())
    clause = accessible_investigations_clause(user)
    if clause is not None:
        stmt = stmt.where(clause)
    if status:
        stmt = stmt.where(Investigation.status == status.value)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(Investigation.title.ilike(like) | Investigation.reference.ilike(like))
    return list(db.scalars(stmt))


@router.get("/{investigation_id}", response_model=InvestigationOut)
def get_investigation(investigation_id: uuid.UUID, user: User = Depends(require_roles(*CONSOLE_ROLES)),
                      db: Session = Depends(get_db)):
    return load_investigation(db, user, investigation_id)


@router.patch("/{investigation_id}", response_model=InvestigationOut)
def update_investigation(
    investigation_id: uuid.UUID, body: InvestigationUpdate, request: Request,
    user: User = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db),
):
    inv = load_investigation(db, user, investigation_id, write=True)
    if inv.status in CLOSED:
        raise AppError(409, f"Investigation is {inv.status} and can no longer be edited")
    changes = body.model_dump(exclude_unset=True)
    if "title" in changes and changes["title"] is None:
        raise AppError(422, "title cannot be empty")
    if "assigned_investigator_id" in changes:
        _check_investigator(db, changes["assigned_investigator_id"])
    for k, v in changes.items():
        setattr(inv, k, v)
    audit.record(db, "investigation.updated", request=request, user=user, investigation_id=inv.id,
                 data={"fields": sorted(changes)})
    db.commit()
    notify(inv.id, "investigation.updated")
    return inv


@router.post("/{investigation_id}/status", response_model=InvestigationOut)
def change_status(
    investigation_id: uuid.UUID, body: StatusChange, request: Request,
    user: User = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db),
):
    inv = load_investigation(db, user, investigation_id, write=True)
    target = body.status.value
    if target not in TRANSITIONS[inv.status]:
        raise AppError(409, f"Cannot move an investigation from {inv.status} to {target}", code="INVALID_TRANSITION")
    if target == S.ACTIVE.value and not (inv.authorization_basis or "").strip():
        raise AppError(422, "Record the authorization basis before activating the investigation")
    previous = inv.status
    inv.status = target
    now = datetime.now(timezone.utc)
    if target == S.ACTIVE.value and inv.activated_at is None:
        inv.activated_at = now
    ended = []
    if target in (S.SUSPENDED.value, S.COMPLETED.value):
        ended = _end_live_sessions(db, inv, request, user, f"investigation {target}")
    if target == S.COMPLETED.value:
        inv.closed_at = now
    audit.record(db, "investigation.status_changed", request=request, user=user, investigation_id=inv.id,
                 data={"from": previous, "to": target, "note": body.note, "sessions_terminated": len(ended)})
    db.commit()
    for s in ended:
        announce_termination(s)
    notify(inv.id, "investigation.status_changed", status=target)
    return inv


@router.post("/{investigation_id}/close", response_model=InvestigationOut)
def close_investigation(
    investigation_id: uuid.UUID, request: Request,
    user: User = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db),
):
    inv = load_investigation(db, user, investigation_id, write=True)
    if inv.status in CLOSED:
        raise AppError(409, f"Investigation is already {inv.status}")
    previous = inv.status
    ended = _end_live_sessions(db, inv, request, user, "investigation closed")
    inv.status = S.COMPLETED.value
    inv.closed_at = datetime.now(timezone.utc)
    audit.record(db, "investigation.closed", request=request, user=user, investigation_id=inv.id,
                 data={"from": previous, "sessions_terminated": len(ended)})
    db.commit()
    for s in ended:
        announce_termination(s)
    notify(inv.id, "investigation.status_changed", status=inv.status)
    return inv


# ---------------------------------------------------------------- assignments


@router.get("/{investigation_id}/assignments", response_model=list[AssignmentOut])
def list_assignments(investigation_id: uuid.UUID, user: User = Depends(require_roles(*CONSOLE_ROLES)),
                     db: Session = Depends(get_db)):
    load_investigation(db, user, investigation_id)
    rows = db.execute(
        select(InvestigationAssignment, User)
        .join(User, User.id == InvestigationAssignment.user_id)
        .where(InvestigationAssignment.investigation_id == investigation_id)
        .order_by(InvestigationAssignment.assigned_at)
    ).all()
    return [AssignmentOut(user_id=u.id, email=u.email, full_name=u.full_name, assigned_at=a.assigned_at)
            for a, u in rows]


@router.post("/{investigation_id}/assignments", response_model=AssignmentOut, status_code=201)
def add_assignment(
    investigation_id: uuid.UUID, body: AssignmentCreate, request: Request,
    user: User = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db),
):
    inv = load_investigation(db, user, investigation_id, write=True)
    target = db.get(User, body.user_id)
    if target is None or not target.is_active or not target.has_role(*CONSOLE_ROLES):
        raise AppError(422, "Only active investigator, analyst or admin accounts can be assigned")
    exists = db.scalars(select(InvestigationAssignment).where(
        InvestigationAssignment.investigation_id == inv.id, InvestigationAssignment.user_id == target.id)).first()
    if exists:
        raise AppError(409, "User is already assigned")
    a = InvestigationAssignment(investigation_id=inv.id, user_id=target.id, assigned_by=user.id)
    db.add(a)
    audit.record(db, "investigation.assigned", request=request, user=user, investigation_id=inv.id,
                 data={"user_id": target.id})
    db.commit()
    return AssignmentOut(user_id=target.id, email=target.email, full_name=target.full_name, assigned_at=a.assigned_at)


@router.delete("/{investigation_id}/assignments/{user_id}", status_code=204)
def remove_assignment(
    investigation_id: uuid.UUID, user_id: uuid.UUID, request: Request,
    user: User = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db),
):
    inv = load_investigation(db, user, investigation_id, write=True)
    a = db.scalars(select(InvestigationAssignment).where(
        InvestigationAssignment.investigation_id == inv.id, InvestigationAssignment.user_id == user_id)).first()
    if a is None:
        raise AppError(404, "Assignment not found")
    db.delete(a)
    audit.record(db, "investigation.unassigned", request=request, user=user, investigation_id=inv.id,
                 data={"user_id": user_id})
    db.commit()


@router.get("/{investigation_id}/sessions", response_model=list[SessionOut])
def list_sessions(investigation_id: uuid.UUID, user: User = Depends(require_roles(*CONSOLE_ROLES)),
                  db: Session = Depends(get_db)):
    load_investigation(db, user, investigation_id)
    rows = db.scalars(select(ParticipantSession).where(ParticipantSession.investigation_id == investigation_id)
                      .order_by(ParticipantSession.created_at.desc()))
    return [session_out(s) for s in rows]

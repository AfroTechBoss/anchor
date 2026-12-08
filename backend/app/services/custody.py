"""Chain of custody. Every event links to the one before it for the same evidence item."""

import uuid
from enum import Enum

from sqlalchemy import exists, select
from sqlalchemy.orm import Session, aliased

from app.models import Evidence, EvidenceCustodyEvent, User


class CustodyAction(str, Enum):
    ACQUIRED = "acquired"
    REGISTERED = "registered"
    TRANSFERRED = "transferred"
    ACCESSED = "accessed"
    EXAMINED = "examined"
    EXPORTED = "exported"
    INTEGRITY_VERIFIED = "integrity_verified"
    ARCHIVED = "archived"
    DISPOSED = "disposed"


def _tail_id(db: Session, evidence_id: uuid.UUID) -> uuid.UUID | None:
    nxt = aliased(EvidenceCustodyEvent)
    stmt = select(EvidenceCustodyEvent.id).where(
        EvidenceCustodyEvent.evidence_id == evidence_id,
        ~exists().where(nxt.previous_event_id == EvidenceCustodyEvent.id),
    )
    return db.scalars(stmt).first()


def add_event(
    db: Session,
    evidence: Evidence,
    action: CustodyAction,
    *,
    user: User | None = None,
    actor_label: str | None = None,
    details: dict | None = None,
) -> EvidenceCustodyEvent:
    ev = EvidenceCustodyEvent(
        id=uuid.uuid4(),
        evidence_id=evidence.id,
        actor_id=user.id if user else None,
        actor_label=actor_label or (user.email if user else "system"),
        action=action.value,
        details={k: (str(v) if isinstance(v, uuid.UUID) else v) for k, v in (details or {}).items()},
        previous_event_id=_tail_id(db, evidence.id),
    )
    db.add(ev)
    db.flush()  # the next event in this transaction must see this one as the tail
    return ev


def chain(db: Session, evidence_id: uuid.UUID) -> list[EvidenceCustodyEvent]:
    """Events in chain order (following previous_event_id), not just timestamp order."""
    events = list(db.scalars(select(EvidenceCustodyEvent).where(EvidenceCustodyEvent.evidence_id == evidence_id)))
    by_prev = {e.previous_event_id: e for e in events}
    ordered, cur = [], by_prev.get(None)
    while cur is not None and len(ordered) < len(events):
        ordered.append(cur)
        cur = by_prev.get(cur.id)
    return ordered

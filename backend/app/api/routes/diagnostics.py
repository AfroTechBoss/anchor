"""Network diagnostics limited to Anchor's own API / WebSocket traffic."""

import uuid
from datetime import datetime, timezone
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import (
    CONSOLE_ROLES,
    ParticipantContext,
    load_investigation,
    participant_context,
    require_acquisition,
    require_roles,
)
from app.core.db import get_db
from app.core.errors import AppError
from app.models import Capability, NetworkDiagnostic, User
from app.schemas import DiagnosticBatch, DiagnosticOut
from app.services import audit
from app.services.ratelimit import key_for, participant_limiter
from app.services.realtime import notify
from app.services.sessions import touch

router = APIRouter(tags=["diagnostics"])


def _own_path(endpoint: str) -> str:
    """Keep only the path (no host, query or fragment) and refuse anything outside Anchor's API."""
    path = urlsplit(endpoint).path or ""
    if not (path.startswith("/api/") or path == "/ws" or path.startswith("/ws/")) or ".." in path:
        raise AppError(400, "Diagnostics may only describe Anchor's own API traffic")
    return path[:500]


@router.post("/sessions/{session_id}/diagnostics", status_code=201)
def submit_diagnostics(session_id: uuid.UUID, body: DiagnosticBatch, request: Request,
                       ctx: ParticipantContext = Depends(participant_context), db: Session = Depends(get_db)):
    participant_limiter.hit(key_for(request, f"session:{session_id}"))
    require_acquisition(ctx, Capability.NETWORK_DIAGNOSTICS)
    s = ctx.session
    rows = [NetworkDiagnostic(session_id=s.id, investigation_id=s.investigation_id, kind=r.kind,
                              endpoint=_own_path(r.endpoint), method=r.method, status_code=r.status_code,
                              duration_ms=r.duration_ms, outcome=r.outcome, recorded_at=r.recorded_at)
            for r in body.records]
    db.add_all(rows)
    touch(s)
    failures = sum(r.outcome not in ("ok", "ws_open", "ws_closed") for r in rows)
    audit.record(db, "diagnostics.received", request=request, actor_type="participant", actor_label="participant",
                 investigation_id=s.investigation_id, session_id=s.id,
                 data={"count": len(rows), "failures": failures})
    db.commit()
    notify(s.investigation_id, "diagnostics.received", session_id=s.id, count=len(rows), failures=failures)
    return {"success": True, "accepted": len(rows), "received_at": datetime.now(timezone.utc)}


@router.get("/investigations/{investigation_id}/diagnostics", response_model=list[DiagnosticOut])
def list_diagnostics(investigation_id: uuid.UUID, session_id: uuid.UUID | None = None,
                     limit: int = Query(500, ge=1, le=5000),
                     user: User = Depends(require_roles(*CONSOLE_ROLES)), db: Session = Depends(get_db)):
    inv = load_investigation(db, user, investigation_id)
    q = select(NetworkDiagnostic).where(NetworkDiagnostic.investigation_id == inv.id)
    if session_id:
        q = q.where(NetworkDiagnostic.session_id == session_id)
    return [DiagnosticOut.model_validate(r)
            for r in db.scalars(q.order_by(NetworkDiagnostic.recorded_at.desc()).limit(limit)).all()]

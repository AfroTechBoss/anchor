"""Consent-based browser geolocation observations."""

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import (
    CONSOLE_ROLES,
    ParticipantContext,
    _as_utc,
    load_investigation,
    participant_context,
    require_acquisition,
    require_roles,
)
from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError
from app.models import Capability, LocationObservation, User
from app.schemas import LocationAck, LocationIn, LocationOut
from app.services import audit
from app.services.ratelimit import key_for, participant_limiter
from app.services.realtime import notify
from app.services.sessions import touch

router = APIRouter(tags=["location"])


@router.post("/sessions/{session_id}/location", response_model=LocationAck, status_code=201)
def submit_location(session_id: uuid.UUID, body: LocationIn, request: Request,
                    ctx: ParticipantContext = Depends(participant_context), db: Session = Depends(get_db)):
    participant_limiter.hit(key_for(request, f"session:{session_id}"))
    require_acquisition(ctx, Capability.GEOLOCATION)
    s = ctx.session
    now = datetime.now(timezone.utc)
    last = db.scalar(select(LocationObservation.received_at).where(LocationObservation.session_id == s.id)
                     .order_by(LocationObservation.received_at.desc()).limit(1))
    min_gap = get_settings().MIN_LOCATION_INTERVAL_SECONDS
    if last is not None and now - _as_utc(last) < timedelta(seconds=min_gap):
        raise AppError(429, f"Location updates are limited to one every {min_gap} seconds")
    obs = LocationObservation(session_id=s.id, investigation_id=s.investigation_id, latitude=body.latitude,
                              longitude=body.longitude, accuracy=body.accuracy, altitude=body.altitude,
                              captured_at=body.captured_at, received_at=now)
    db.add(obs)
    touch(s)
    db.flush()
    # Coordinates are deliberately kept out of the audit log; only the fact of an observation is recorded.
    audit.record(db, "location.received", request=request, actor_type="participant", actor_label="participant",
                 investigation_id=s.investigation_id, session_id=s.id, data={"observation_id": str(obs.id)})
    db.commit()
    notify(s.investigation_id, "location.received", session_id=s.id, observation_id=obs.id,
           latitude=float(obs.latitude), longitude=float(obs.longitude), accuracy=obs.accuracy,
           captured_at=obs.captured_at.isoformat())
    return LocationAck(observation_id=obs.id, received_at=now)


@router.get("/investigations/{investigation_id}/locations", response_model=list[LocationOut])
def list_locations(investigation_id: uuid.UUID, session_id: uuid.UUID | None = None,
                   limit: int = Query(500, ge=1, le=5000),
                   user: User = Depends(require_roles(*CONSOLE_ROLES)), db: Session = Depends(get_db)):
    inv = load_investigation(db, user, investigation_id)
    q = select(LocationObservation).where(LocationObservation.investigation_id == inv.id)
    if session_id:
        q = q.where(LocationObservation.session_id == session_id)
    rows = db.scalars(q.order_by(LocationObservation.captured_at.desc()).limit(limit)).all()
    return [LocationOut.model_validate(r) for r in rows]

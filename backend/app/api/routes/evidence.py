"""Evidence intake, retrieval, integrity verification and chain of custody."""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, Header, Request, UploadFile
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import (
    CONSOLE_ROLES,
    WRITE_ROLES,
    bearer,
    load_investigation,
    require_acquisition,
    require_roles,
    resolve_participant,
    user_from_token,
)
from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError
from app.models import Capability, Evidence, EvidenceStatus, EvidenceType, InvestigationStatus, User
from app.schemas import CustodyEventOut, EvidenceArchive, EvidenceOut, VerifyResult
from app.services import audit, custody
from app.services.custody import CustodyAction
from app.services.ratelimit import key_for, participant_limiter
from app.services.realtime import notify
from app.services.sessions import touch
from app.storage import calculate_sha256, extension_for, normalize_mime, resolve_key, store_upload

router = APIRouter(tags=["evidence"])

CAPABILITY_FOR = {
    EvidenceType.AUDIO: Capability.MICROPHONE,
    EvidenceType.IMAGE: Capability.CAMERA,
    EvidenceType.VIDEO: Capability.CAMERA,
}


def _evidence_for(db: Session, user: User, evidence_id: uuid.UUID, *, write: bool = False) -> Evidence:
    ev = db.get(Evidence, evidence_id)
    if ev is None:
        raise AppError(404, "Evidence not found")
    load_investigation(db, user, ev.investigation_id, write=write)
    return ev


@router.post("/evidence", response_model=EvidenceOut, status_code=201)
async def upload_evidence(
    request: Request,
    file: UploadFile = File(...),
    evidence_type: EvidenceType = Form(...),
    session_id: uuid.UUID | None = Form(None),
    investigation_id: uuid.UUID | None = Form(None),
    acquired_at: datetime | None = Form(None),
    duration_seconds: float | None = Form(None, ge=0),
    camera_facing: str | None = Form(None, pattern="^(user|environment|unknown)$"),
    client_upload_id: str | None = Form(None, min_length=8, max_length=64),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    user: User | None = None
    session = None
    if x_session_token:
        if session_id is None:
            raise AppError(422, "session_id is required")
        participant_limiter.hit(key_for(request, f"session:{session_id}"))
        ctx = resolve_participant(db, session_id, x_session_token, request)
        cap = CAPABILITY_FOR.get(evidence_type)
        if cap is None:
            raise AppError(403, "Participants may only submit audio, image or video evidence")
        require_acquisition(ctx, cap)
        session, inv = ctx.session, ctx.investigation
    elif creds:
        user = user_from_token(db, creds.credentials)
        if not user.has_role(*WRITE_ROLES):
            raise AppError(403, "Insufficient permissions")
        if investigation_id is None:
            raise AppError(422, "investigation_id is required")
        inv = load_investigation(db, user, investigation_id, write=True)
        if inv.status != InvestigationStatus.ACTIVE.value:
            raise AppError(403, "Investigation is not active", code="INVESTIGATION_INACTIVE")
    else:
        raise AppError(401, "Authentication required")

    if evidence_type == EvidenceType.AUDIO and duration_seconds and duration_seconds > settings.MAX_AUDIO_SECONDS:
        raise AppError(422, f"Audio recordings are limited to {settings.MAX_AUDIO_SECONDS} seconds")

    if client_upload_id and session is not None:
        existing = db.scalar(select(Evidence).where(Evidence.session_id == session.id,
                                                    Evidence.client_upload_id == client_upload_id))
        if existing is not None:  # idempotent retry from an unreliable connection
            return EvidenceOut.model_validate(existing)

    mime = normalize_mime(file.content_type)
    ext = extension_for(evidence_type, mime)
    stored = await store_upload(file, inv.id, ext)
    now = datetime.now(timezone.utc)
    label = user.email if user else "participant"
    ev = Evidence(
        investigation_id=inv.id, session_id=session.id if session else None, evidence_type=evidence_type.value,
        status=EvidenceStatus.REGISTERED.value, original_filename=(file.filename or f"upload.{ext}")[:255],
        storage_key=stored.storage_key, mime_type=mime, file_size=stored.size, sha256_hash=stored.sha256,
        duration_seconds=duration_seconds, camera_facing=camera_facing,
        client_upload_id=client_upload_id if session else None,
        acquired_at=acquired_at or now, registered_at=now, acquired_by=user.id if user else None,
    )
    db.add(ev)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        resolve_key(stored.storage_key).unlink(missing_ok=True)
        existing = db.scalar(select(Evidence).where(Evidence.session_id == ev.session_id,
                                                    Evidence.client_upload_id == client_upload_id))
        if existing is None:
            raise AppError(409, "Evidence could not be registered")
        return EvidenceOut.model_validate(existing)
    custody.add_event(db, ev, CustodyAction.ACQUIRED, user=user, actor_label=label,
                      details={"camera_facing": camera_facing} if camera_facing else None)
    custody.add_event(db, ev, CustodyAction.REGISTERED, user=user, actor_label=label,
                      details={"sha256": stored.sha256, "size": stored.size})
    if session is not None:
        touch(session)
    audit.record(db, "evidence.registered", request=request, user=user,
                 actor_type=None if user else "participant", actor_label=label,
                 investigation_id=inv.id, session_id=ev.session_id,
                 data={"evidence_id": str(ev.id), "type": ev.evidence_type, "size": ev.file_size,
                       "sha256": ev.sha256_hash})
    db.commit()
    notify(inv.id, "evidence.registered", evidence_id=ev.id, session_id=ev.session_id,
           evidence_type=ev.evidence_type, file_size=ev.file_size)
    return EvidenceOut.model_validate(ev)


@router.get("/evidence/{evidence_id}", response_model=EvidenceOut)
def get_evidence(evidence_id: uuid.UUID, user: User = Depends(require_roles(*CONSOLE_ROLES)),
                 db: Session = Depends(get_db)):
    ev = _evidence_for(db, user, evidence_id)
    custody.add_event(db, ev, CustodyAction.ACCESSED, user=user, details={"view": "metadata"})
    db.commit()
    return EvidenceOut.model_validate(ev)


@router.get("/evidence/{evidence_id}/download")
def download_evidence(evidence_id: uuid.UUID, request: Request, user: User = Depends(require_roles(*CONSOLE_ROLES)),
                      db: Session = Depends(get_db)):
    ev = _evidence_for(db, user, evidence_id)
    path = resolve_key(ev.storage_key)
    if not path.is_file():
        raise AppError(404, "Evidence file is missing from storage")
    custody.add_event(db, ev, CustodyAction.EXPORTED, user=user)
    audit.record(db, "evidence.downloaded", request=request, user=user, investigation_id=ev.investigation_id,
                 session_id=ev.session_id, data={"evidence_id": str(ev.id)})
    db.commit()
    return FileResponse(path, media_type=ev.mime_type, filename=ev.original_filename,
                        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
                                 "X-Evidence-SHA256": ev.sha256_hash})


@router.get("/investigations/{investigation_id}/evidence", response_model=list[EvidenceOut])
def list_evidence(investigation_id: uuid.UUID, evidence_type: EvidenceType | None = None,
                  session_id: uuid.UUID | None = None,
                  user: User = Depends(require_roles(*CONSOLE_ROLES)), db: Session = Depends(get_db)):
    inv = load_investigation(db, user, investigation_id)
    q = select(Evidence).where(Evidence.investigation_id == inv.id)
    if evidence_type:
        q = q.where(Evidence.evidence_type == evidence_type.value)
    if session_id:
        q = q.where(Evidence.session_id == session_id)
    return [EvidenceOut.model_validate(e) for e in db.scalars(q.order_by(Evidence.registered_at.desc())).all()]


@router.post("/evidence/{evidence_id}/verify", response_model=VerifyResult)
def verify_evidence(evidence_id: uuid.UUID, request: Request, user: User = Depends(require_roles(*CONSOLE_ROLES)),
                    db: Session = Depends(get_db)):
    ev = _evidence_for(db, user, evidence_id)
    computed = calculate_sha256(ev.storage_key)
    ok = computed is not None and computed == ev.sha256_hash
    now = datetime.now(timezone.utc)
    ev.last_verified_at, ev.last_verification_ok = now, ok
    custody.add_event(db, ev, CustodyAction.INTEGRITY_VERIFIED, user=user,
                      details={"result": "match" if ok else ("missing" if computed is None else "mismatch"),
                               "computed": computed})
    audit.record(db, "evidence.integrity_verified" if ok else "evidence.integrity_failed", request=request,
                 user=user, investigation_id=ev.investigation_id, session_id=ev.session_id,
                 data={"evidence_id": str(ev.id), "reference": ev.sha256_hash, "computed": computed})
    db.commit()
    if not ok:
        notify(ev.investigation_id, "evidence.integrity_failed", evidence_id=ev.id)
    return VerifyResult(evidence_id=ev.id, reference_hash=ev.sha256_hash, computed_hash=computed or "",
                        integrity_verified=ok, verified_at=now)


@router.get("/evidence/{evidence_id}/custody", response_model=list[CustodyEventOut])
def custody_chain(evidence_id: uuid.UUID, user: User = Depends(require_roles(*CONSOLE_ROLES)),
                  db: Session = Depends(get_db)):
    ev = _evidence_for(db, user, evidence_id)
    return [CustodyEventOut.model_validate(c) for c in custody.chain(db, ev.id)]


@router.post("/evidence/{evidence_id}/archive", response_model=EvidenceOut)
def archive_evidence(evidence_id: uuid.UUID, body: EvidenceArchive, request: Request,
                     user: User = Depends(require_roles(*WRITE_ROLES)), db: Session = Depends(get_db)):
    ev = _evidence_for(db, user, evidence_id, write=True)
    if ev.status != EvidenceStatus.REGISTERED.value:
        raise AppError(409, f"Evidence is already {ev.status}")
    ev.status = EvidenceStatus.ARCHIVED.value
    custody.add_event(db, ev, CustodyAction.ARCHIVED, user=user, details={"note": body.note} if body.note else None)
    audit.record(db, "evidence.archived", request=request, user=user, investigation_id=ev.investigation_id,
                 data={"evidence_id": str(ev.id)})
    db.commit()
    return EvidenceOut.model_validate(ev)

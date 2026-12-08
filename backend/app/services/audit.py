"""Append-only audit trail. Callers pass sanitized data only: never tokens, passwords or payloads."""

import ipaddress
import uuid

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.errors import request_id
from app.models import AuditEvent, User

_SENSITIVE_KEYS = {"password", "token", "access_token", "authorization", "cookie", "secret"}


def _sanitize(data: dict | None) -> dict:
    clean: dict = {}
    for k, v in (data or {}).items():
        if k.lower() in _SENSITIVE_KEYS:
            continue
        if isinstance(v, uuid.UUID):
            v = str(v)
        elif isinstance(v, dict):
            v = _sanitize(v)
        clean[k] = v
    return clean


def client_ip(request: Request | None) -> str | None:
    if request is None or request.client is None:
        return None
    try:
        return str(ipaddress.ip_address(request.client.host))
    except ValueError:
        return None


def record(
    db: Session,
    event_type: str,
    *,
    request: Request | None = None,
    user: User | None = None,
    actor_type: str | None = None,
    actor_label: str | None = None,
    investigation_id: uuid.UUID | None = None,
    session_id: uuid.UUID | None = None,
    data: dict | None = None,
) -> AuditEvent:
    ev = AuditEvent(
        actor_id=user.id if user else None,
        actor_type=actor_type or ("user" if user else "system"),
        actor_label=actor_label or (user.email if user else None),
        investigation_id=investigation_id,
        session_id=session_id,
        event_type=event_type,
        event_data=_sanitize(data),
        ip_address=client_ip(request),
        request_id=request_id(request) if request is not None else None,
    )
    db.add(ev)
    return ev

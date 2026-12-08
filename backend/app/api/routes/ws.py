"""WebSocket live updates. The first frame must authenticate: {"type":"auth", ...}."""

import asyncio
import json
import uuid

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.api.deps import CONSOLE_ROLES, load_investigation, resolve_participant, user_from_token
from app.core.config import get_settings
from app.core.db import SessionLocal
from app.core.errors import AppError
from app.models import InvestigationStatus
from app.services.realtime import hub, investigation_channel, session_channel
from app.services.sessions import status_out

router = APIRouter()


def _origin_ok(ws: WebSocket) -> bool:
    origin = ws.headers.get("origin")
    return origin is None or origin in get_settings().cors_origins


@router.websocket("/ws")
async def live(ws: WebSocket):
    if not _origin_ok(ws):
        await ws.close(code=4403)
        return
    await ws.accept()
    try:
        first = json.loads(await asyncio.wait_for(ws.receive_text(), timeout=10))
    except (asyncio.TimeoutError, ValueError, WebSocketDisconnect):
        await ws.close(code=4401)
        return

    channel: str | None = None
    hello: dict = {}
    try:
        with SessionLocal() as db:
            if first.get("session_id"):  # participant: session channel only
                ctx = resolve_participant(db, uuid.UUID(str(first["session_id"])), first.get("token"), None)
                channel = session_channel(ctx.session.id)
                hello = status_out(ctx.session, ctx.investigation.status == InvestigationStatus.ACTIVE.value
                                   ).model_dump(mode="json")
            else:  # console: one investigation's channel
                user = user_from_token(db, str(first.get("token") or ""))
                if not user.has_role(*CONSOLE_ROLES):
                    raise AppError(403, "Insufficient permissions")
                inv = load_investigation(db, user, uuid.UUID(str(first.get("investigation_id"))))
                channel = investigation_channel(inv.id)
    except (AppError, ValueError, TypeError):
        await ws.close(code=4401)
        return

    hub.subscribe(channel, ws)
    try:
        await ws.send_text(json.dumps({"type": "ready", "channel": channel, "data": hello}))
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text("pong")
    except WebSocketDisconnect:
        pass
    finally:
        hub.unsubscribe(channel, ws)

"""In-process WebSocket fan-out.

Console clients subscribe to one investigation; participant portals subscribe to their own
session (so a termination by the investigator stops acquisition immediately). Messages carry
event metadata only, never media contents or tokens.

Route handlers are synchronous (they run in a worker thread), so publish() hands the send over to
the event loop captured at startup. A multi-process deployment would swap this for Redis pub/sub.
"""

import asyncio
import json
import logging
import uuid
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import WebSocket

log = logging.getLogger("anchor.realtime")


class Hub:
    def __init__(self) -> None:
        self._channels: dict[str, set[WebSocket]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self, channel: str, ws: WebSocket) -> None:
        self._channels[channel].add(ws)

    def unsubscribe(self, channel: str, ws: WebSocket) -> None:
        self._channels[channel].discard(ws)
        if not self._channels[channel]:
            self._channels.pop(channel, None)

    async def _send(self, channel: str, text: str) -> None:
        for ws in list(self._channels.get(channel, ())):
            try:
                await ws.send_text(text)
            except Exception:
                self.unsubscribe(channel, ws)

    def publish(self, channel: str, event_type: str, data: dict | None = None) -> None:
        if not self._channels.get(channel) or self._loop is None:
            return
        payload = {
            "type": event_type,
            "channel": channel,
            "data": {k: (str(v) if isinstance(v, uuid.UUID | datetime) else v) for k, v in (data or {}).items()},
            "sent_at": datetime.now(timezone.utc).isoformat(),
        }
        text = json.dumps(payload)
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is self._loop:
            self._loop.create_task(self._send(channel, text))
        else:
            asyncio.run_coroutine_threadsafe(self._send(channel, text), self._loop)


hub = Hub()


def investigation_channel(investigation_id: uuid.UUID) -> str:
    return f"investigation:{investigation_id}"


def session_channel(session_id: uuid.UUID) -> str:
    return f"session:{session_id}"


def notify(investigation_id: uuid.UUID, event_type: str, **data) -> None:
    try:
        hub.publish(investigation_channel(investigation_id), event_type, data)
        # A participant hears only lifecycle events about its own session (termination, consent changes).
        if data.get("session_id") is not None and event_type.split(".")[0] in ("session", "consent"):
            hub.publish(session_channel(data["session_id"]), event_type, data)
    except Exception:  # live updates are best-effort; never fail the request over them
        log.exception("realtime publish failed")

"""Small in-memory sliding-window rate limiter (per process). Use a shared store such as Redis
when running more than one worker."""

import threading
import time
from collections import defaultdict, deque

from fastapi import Request

from app.core.errors import AppError
from app.services.audit import client_ip


class RateLimiter:
    def __init__(self, limit: int, window_seconds: float) -> None:
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def hit(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and q[0] <= now - self.window:
                q.popleft()
            if len(q) >= self.limit:
                raise AppError(429, "Too many requests; slow down and try again shortly")
            q.append(now)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


login_limiter = RateLimiter(limit=20, window_seconds=60)
participant_limiter = RateLimiter(limit=120, window_seconds=60)


def key_for(request: Request, suffix: str = "") -> str:
    return f"{client_ip(request) or 'unknown'}:{suffix}"

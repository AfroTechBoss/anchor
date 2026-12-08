"""Anchor API entry point."""

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select

from app.api.routes import audit, auth, diagnostics, evidence, investigations, location, sessions, users, ws
from app.core.config import get_settings
from app.core.db import SessionLocal
from app.core.errors import _body, install_error_handlers
from app.models import ROLE_DESCRIPTIONS, Role
from app.services.realtime import hub
from app.storage import root as storage_root


def seed_roles() -> None:
    with SessionLocal() as db:
        have = set(db.scalars(select(Role.name)).all())
        for name, desc in ROLE_DESCRIPTIONS.items():
            if name.value not in have:
                db.add(Role(name=name.value, description=desc))
        db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    hub.bind_loop(asyncio.get_running_loop())
    storage_root()
    seed_roles()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title=settings.APP_NAME, version="1.0.0", lifespan=lifespan,
                  docs_url=None if settings.is_production else "/docs",
                  redoc_url=None, openapi_url=None if settings.is_production else "/openapi.json")
    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=False,
                       allow_methods=["GET", "POST", "PATCH", "DELETE"],
                       allow_headers=["Authorization", "Content-Type", "X-Session-Token", "X-Request-ID"],
                       expose_headers=["X-Request-ID"])

    @app.middleware("http")
    async def guards(request: Request, call_next):
        # Reject declared-oversized uploads before reading the body (streaming limit still applies).
        if request.method == "POST" and request.url.path.endswith("/evidence"):
            length = request.headers.get("content-length")
            if length and length.isdigit() and int(length) > settings.max_upload_bytes + 64 * 1024:
                return JSONResponse(status_code=413, content=_body(
                    request, "FILE_TOO_LARGE", "Upload exceeds the maximum permitted size"))
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Permissions-Policy", "geolocation=(), camera=(), microphone=()")
        if settings.is_production:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response

    install_error_handlers(app)

    @app.get("/health", include_in_schema=False)
    def health():
        return {"status": "ok"}

    for r in (auth, users, investigations, sessions, location, evidence, diagnostics, audit):
        app.include_router(r.router, prefix="/api/v1")
    app.include_router(ws.router, prefix="/api/v1")
    return app


app = create_app()

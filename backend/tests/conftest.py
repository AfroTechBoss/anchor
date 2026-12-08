import os
import tempfile
from pathlib import Path

_TMP = Path(tempfile.mkdtemp(prefix="anchor-test-"))
os.environ.update(
    APP_ENV="test",
    DATABASE_URL=f"sqlite:///{(_TMP / 'test.db').as_posix()}",
    JWT_SECRET="test-secret-that-is-long-enough-for-hs256-0123456789",
    EVIDENCE_STORAGE_PATH=str(_TMP / "evidence"),
    MAX_UPLOAD_SIZE_MB="1",
    MIN_LOCATION_INTERVAL_SECONDS="1",
    FRONTEND_URL="http://testserver",
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app, seed_roles  # noqa: E402
from app.models import Role, RoleName, User  # noqa: E402
from app.security import hash_password  # noqa: E402
from app.services.ratelimit import login_limiter, participant_limiter  # noqa: E402

PASSWORD = "correct-horse-battery-staple"


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    seed_roles()
    login_limiter.reset()
    participant_limiter.reset()
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def make_user(email: str, role: RoleName) -> User:
    with SessionLocal() as db:
        r = db.query(Role).filter(Role.name == role.value).one()
        u = User(email=email, full_name=email.split("@")[0], password_hash=hash_password(PASSWORD), roles=[r])
        db.add(u)
        db.commit()
        return u


def login(client, email: str) -> dict:
    r = client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def investigator(client):
    make_user("inv@example.org", RoleName.INVESTIGATOR)
    return login(client, "inv@example.org")


@pytest.fixture
def active_case(client, investigator):
    """An active investigation plus a session with every capability consented."""
    r = client.post("/api/v1/investigations", headers=investigator,
                    json={"title": "Test case", "authorization_basis": "Signed participant agreement #1"})
    assert r.status_code == 201, r.text
    inv_id = r.json()["id"]
    r = client.post(f"/api/v1/investigations/{inv_id}/status", headers=investigator, json={"status": "active"})
    assert r.status_code == 200, r.text
    r = client.post("/api/v1/sessions", headers=investigator,
                    json={"investigation_id": inv_id, "participant_reference": "P-001"})
    assert r.status_code == 201, r.text
    s = r.json()
    ph = {"X-Session-Token": s["access_token"]}
    r = client.post(f"/api/v1/sessions/{s['id']}/consent", headers=ph, json={
        "consent_version": "1.0",
        "permissions": {"geolocation": True, "microphone": True, "camera": True, "network_diagnostics": True},
    })
    assert r.status_code == 200, r.text
    return {"inv_id": inv_id, "session_id": s["id"], "ph": ph, "auth": investigator}

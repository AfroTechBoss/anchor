"""Spec §10.5 security tests."""
import uuid
from datetime import datetime, timedelta, timezone

import jwt

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.models import Evidence, RoleName
from app.storage import resolve_key
from tests.conftest import login, make_user

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 128


def now():
    return datetime.now(timezone.utc).isoformat()


def upload(client, case, content=JPEG, mime="image/jpeg", etype="image", name="p.jpg"):
    return client.post("/api/v1/evidence", headers=case["ph"],
                       data={"evidence_type": etype, "session_id": case["session_id"], "acquired_at": now()},
                       files={"file": (name, content, mime)})


def test_unauthenticated_access(client):
    for path in ("/api/v1/investigations", "/api/v1/overview", "/api/v1/audit/events", "/api/v1/auth/me"):
        r = client.get(path)
        assert r.status_code == 401
        body = r.json()["error"]
        assert body["code"] and body["message"] and body["request_id"]


def test_unauthorized_evidence_download(client, active_case):
    ev = upload(client, active_case).json()
    # Participant tokens cannot download evidence.
    assert client.get(f"/api/v1/evidence/{ev['id']}/download", headers=active_case["ph"]).status_code == 401
    # An investigator not assigned to the case cannot see it.
    make_user("other@example.org", RoleName.INVESTIGATOR)
    other = login(client, "other@example.org")
    assert client.get(f"/api/v1/evidence/{ev['id']}/download", headers=other).status_code == 404
    ok = client.get(f"/api/v1/evidence/{ev['id']}/download", headers=active_case["auth"])
    assert ok.status_code == 200 and ok.content == JPEG


def test_expired_token(client, investigator):
    s = get_settings()
    me = client.get("/api/v1/auth/me", headers=investigator).json()
    token = jwt.encode({"sub": me["id"], "typ": "access", "ver": 0,
                        "exp": datetime.now(timezone.utc) - timedelta(minutes=1)}, s.JWT_SECRET, algorithm=s.JWT_ALGORITHM)
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_logout_revokes_token(client, investigator):
    assert client.post("/api/v1/auth/logout", headers=investigator).status_code in (200, 204)
    assert client.get("/api/v1/auth/me", headers=investigator).status_code == 401


def test_invalid_session_reference(client, active_case):
    bogus = uuid.uuid4()
    r = client.post(f"/api/v1/sessions/{bogus}/location", headers=active_case["ph"],
                    json={"latitude": 1, "longitude": 1, "accuracy": 5, "captured_at": now()})
    assert r.status_code == 401
    r = client.get(f"/api/v1/sessions/{active_case['session_id']}/portal", headers={"X-Session-Token": "wrong"})
    assert r.status_code == 401


def test_invalid_coordinates(client, active_case):
    sid = active_case["session_id"]
    for lat, lon, acc in ((91, 0, 5), (0, 181, 5), (0, 0, 0), (0, 0, -3)):
        r = client.post(f"/api/v1/sessions/{sid}/location", headers=active_case["ph"],
                        json={"latitude": lat, "longitude": lon, "accuracy": acc, "captured_at": now()})
        assert r.status_code == 422, (lat, lon, acc)
        assert r.json()["error"]["code"]


def test_oversized_upload(client, active_case):
    big = JPEG + b"\x00" * (get_settings().max_upload_bytes + 10)
    assert upload(client, active_case, content=big).status_code == 413


def test_invalid_mime_type(client, active_case):
    assert upload(client, active_case, content=b"MZ\x90\x00", mime="application/x-msdownload", name="a.exe").status_code == 415
    # Declared as JPEG but the bytes are not a JPEG.
    assert upload(client, active_case, content=b"MZ\x90\x00" * 10).status_code == 415


def test_modified_evidence_fails_verification(client, active_case):
    ev = upload(client, active_case).json()
    with SessionLocal() as db:
        key = db.get(Evidence, uuid.UUID(ev["id"])).storage_key
    path = resolve_key(key)
    import os, stat
    os.chmod(path, stat.S_IWRITE | stat.S_IREAD)  # stored evidence is read-only; an attacker must bypass that
    path.write_bytes(path.read_bytes() + b"tampered")
    v = client.post(f"/api/v1/evidence/{ev['id']}/verify", headers=active_case["auth"]).json()
    assert v["integrity_verified"] is False and v["computed_hash"] != v["reference_hash"]
    audit = client.get(f"/api/v1/investigations/{active_case['inv_id']}/audit", headers=active_case["auth"]).json()
    assert any(a["event_type"] == "evidence.integrity_failed" for a in audit)


def test_withdrawn_consent_stops_acquisition(client, active_case):
    sid, ph = active_case["session_id"], active_case["ph"]
    assert client.post(f"/api/v1/sessions/{sid}/withdraw", headers=ph, json={"capability": "geolocation"}).status_code == 200
    r = client.post(f"/api/v1/sessions/{sid}/location", headers=ph,
                    json={"latitude": 1, "longitude": 1, "accuracy": 5, "captured_at": now()})
    assert r.status_code == 403 and r.json()["error"]["code"] == "CONSENT_REQUIRED"
    client.post(f"/api/v1/sessions/{sid}/withdraw", headers=ph, json={"capability": "camera"})
    assert upload(client, active_case).status_code == 403
    status = client.get(f"/api/v1/sessions/{sid}/status", headers=ph).json()
    assert "geolocation" not in status["authorized_capabilities"]


def test_terminated_session_rejects_submissions(client, active_case):
    sid, ph = active_case["session_id"], active_case["ph"]
    assert client.post(f"/api/v1/sessions/{sid}/terminate", headers=ph, json={}).status_code == 200
    assert upload(client, active_case).status_code in (401, 403)
    r = client.post(f"/api/v1/sessions/{sid}/diagnostics", headers=ph, json={"records": [
        {"kind": "http", "endpoint": "/api/v1/x", "method": "GET", "status_code": 200, "duration_ms": 5,
         "outcome": "ok", "recorded_at": now()}]})
    assert r.status_code in (401, 403)


def test_unauthorized_role(client, active_case):
    make_user("analyst@example.org", RoleName.ANALYST)
    make_user("auditor@example.org", RoleName.AUDITOR)
    analyst = login(client, "analyst@example.org")
    auditor = login(client, "auditor@example.org")
    assert client.post("/api/v1/investigations", headers=analyst, json={"title": "Nope"}).status_code == 403
    assert client.post("/api/v1/sessions", headers=analyst,
                       json={"investigation_id": active_case["inv_id"], "participant_reference": "x"}).status_code == 403
    assert client.get("/api/v1/audit/events", headers=analyst).status_code == 403
    assert client.get("/api/v1/audit/events", headers=auditor).status_code == 200
    assert client.post("/api/v1/users", headers=active_case["auth"],
                       json={"email": "x@example.org", "password": "x" * 14, "roles": ["super_admin"]}).status_code == 403


def test_diagnostics_limited_to_own_traffic(client, active_case):
    r = client.post(f"/api/v1/sessions/{active_case['session_id']}/diagnostics", headers=active_case["ph"], json={"records": [
        {"kind": "http", "endpoint": "https://bank.example.com/login", "method": "GET", "status_code": 200,
         "duration_ms": 5, "outcome": "ok", "recorded_at": now()}]})
    assert r.status_code == 400


def test_login_lockout_and_no_secret_logging(client, caplog):
    make_user("lock@example.org", RoleName.INVESTIGATOR)
    codes = [client.post("/api/v1/auth/login", json={"email": "lock@example.org", "password": "wrong-pass-123"}).status_code
             for _ in range(6)]
    assert codes[0] == 401 and codes[-1] in (423, 429)
    assert "wrong-pass-123" not in caplog.text


def test_audit_log_is_append_only(client, active_case):
    import pytest
    from app.models import AuditEvent
    with SessionLocal() as db:
        ev = db.query(AuditEvent).first()
        ev.event_type = "tampered"
        with pytest.raises(Exception):
            db.commit()

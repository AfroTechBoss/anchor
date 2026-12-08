"""Spec §10.3: the end-to-end integration flow."""
from datetime import datetime, timezone

WEBM = b"\x1a\x45\xdf\xa3" + b"\x00" * 256


def now():
    return datetime.now(timezone.utc).isoformat()


def test_full_flow(client, active_case):
    sid, ph, auth = active_case["session_id"], active_case["ph"], active_case["auth"]

    r = client.post(f"/api/v1/sessions/{sid}/location", headers=ph,
                    json={"latitude": 6.5244, "longitude": 3.3792, "accuracy": 25, "captured_at": now()})
    assert r.status_code == 201, r.text

    locs = client.get(f"/api/v1/investigations/{active_case['inv_id']}/locations", headers=auth).json()
    assert len(locs) == 1 and locs[0]["accuracy"] == 25

    r = client.post("/api/v1/evidence", headers=ph,
                    data={"evidence_type": "audio", "session_id": sid, "acquired_at": now(), "duration_seconds": "3"},
                    files={"file": ("clip.webm", WEBM, "audio/webm")})
    assert r.status_code == 201, r.text
    ev = r.json()
    assert len(ev["sha256_hash"]) == 64

    meta = client.get(f"/api/v1/evidence/{ev['id']}", headers=auth)
    assert meta.status_code == 200 and meta.json()["sha256_hash"] == ev["sha256_hash"]

    v = client.post(f"/api/v1/evidence/{ev['id']}/verify", headers=auth).json()
    assert v["integrity_verified"] is True

    custody = client.get(f"/api/v1/evidence/{ev['id']}/custody", headers=auth).json()
    actions = [c["action"] for c in custody]
    assert actions[:2] == ["acquired", "registered"] and "integrity_verified" in actions

    r = client.post(f"/api/v1/sessions/{sid}/terminate", headers=auth, json={"reason": "done"})
    assert r.status_code == 200, r.text

    r = client.post(f"/api/v1/sessions/{sid}/location", headers=ph,
                    json={"latitude": 6.5, "longitude": 3.3, "accuracy": 10, "captured_at": now()})
    assert r.status_code in (401, 403)

    audit = client.get(f"/api/v1/investigations/{active_case['inv_id']}/audit", headers=auth).json()
    types = {a["event_type"] for a in audit}
    assert {"session.created", "consent.recorded", "evidence.registered"} <= types
    # Coordinates must never be copied into the audit log.
    assert "6.5244" not in str(audit)

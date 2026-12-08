# Security notes

## What Anchor is not

These exclusions are architectural requirements:

- Not a covert surveillance platform, remote-access trojan or browser exploitation framework.
- Not a tool for secretly recording people: every capture needs recorded consent **and** the browser's own permission, and shows a visible indicator (REC timer, camera preview, interval countdown).
- Does not bypass operating-system or browser privacy controls, camera indicators or permission prompts. A consent record is never treated as permission to skip a browser prompt.
- Cannot obtain call logs, messages or other private device data.
- Network diagnostics record only the portal's own requests to Anchor (path with ids removed, method, status, duration, outcome). No payloads, headers or unrelated traffic.

## Accuracy and capability claims

- Locations always carry the browser-reported accuracy radius; the map draws it as a circle and never presents a point as exact.
- Simultaneous front and rear camera use is hardware- and browser-dependent and is not offered as a guaranteed capability. The portal uses one camera at a time.

## Authentication

- Passwords hashed with Argon2id; minimum 12 characters; login throttling and lockout.
- Short-lived JWT access tokens bound to a per-user `token_version`; logout or deactivation revokes all tokens.
- Participant tokens are random, sent in the `X-Session-Token` header (the portal moves it out of the URL fragment on load) and stored only as a hash. They expire and stop working when the session is terminated.
- Role checks on every endpoint; analysts only see investigations they are assigned to.

## Evidence integrity

- SHA-256 computed server-side while streaming the upload; files are written once, read-only, under a server-generated name.
- Evidence is never silently overwritten: duplicate `client_upload_id`s return the existing record.
- Every access, download and verification adds a chain-of-custody event linked to the previous one.
- Integrity verification recomputes the hash; a mismatch is flagged, audited and broadcast.

## Audit

- Audit and custody tables are append-only (ORM guards plus PostgreSQL triggers that reject UPDATE/DELETE).
- Authorization headers, cookies, passwords, tokens and payload contents are never logged.

## Deployment checklist

- Real `.env` only on the host; `.env` is git-ignored. Use `backend/.env.example` as the template.
- `APP_ENV=production` refuses to start without a strong `JWT_SECRET` (32+ chars).
- Database port is not exposed; no unauthenticated admin panel; no production credentials in a development tunnel.
- Serve over HTTPS; set `FRONTEND_URL` / `CORS_ORIGINS` to exact origins.
- Back up `EVIDENCE_STORAGE_PATH` and the database together, and apply each investigation's retention deadline.

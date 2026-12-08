# Anchor

Browser-based digital intelligence and digital forensics platform for **consented, disclosed** evidence collection.

Two interfaces:

- **Investigator Console** (`/`): investigations, participant sessions, location map, audio / camera / video evidence, network diagnostics, evidence repository with SHA-256 integrity and chain of custody, append-only audit log, user administration.
- **Participant Portal** (`/portal/{session_id}#t={token}`): shows who is asking and why, records per-capability consent, and only then collects data, with visible indicators, per-capability withdrawal and an End session button.

Anchor is **not** a covert surveillance tool, RAT or browser exploitation framework. It never bypasses browser permission prompts or camera indicators, never claims a coordinate is exact (accuracy radius is always shown), and only records diagnostics about its own traffic. See [docs/SECURITY.md](docs/SECURITY.md).

## Stack

| Layer | Tech |
|---|---|
| Backend | FastAPI, SQLAlchemy 2, Alembic, PostgreSQL (Neon), Argon2id, PyJWT |
| Frontend | React + TypeScript (Vite), Tailwind, React Router, Axios, Leaflet, Recharts |
| Live updates | WebSocket at `/api/v1/ws` |
| HTTPS testing | ngrok (see [docs/NGROK.md](docs/NGROK.md)) |

## Quick start (Windows / PowerShell)

1. Database (Neon): create a project at neon.tech, then copy its connection string
   (Connect > Connection string) into `DATABASE_URL` in `backend/.env` in step 2.
   Keep `?sslmode=require`. Use a development branch, not production data.

   Prefer a local database instead? Set `POSTGRES_PASSWORD` in a root `.env`, run
   `docker compose up -d db`, and use the commented Docker URL in `.env.example`.

2. Backend:

```powershell
cd backend
python -m venv venv
venv\Scripts\pip install -r requirements.txt
Copy-Item .env.example .env   # then set DATABASE_URL (Neon) and JWT_SECRET
venv\Scripts\alembic upgrade head
venv\Scripts\python -m app.cli create-admin --email you@example.org --name "Your Name"
venv\Scripts\uvicorn app.main:app --reload --port 8000
```

3. Frontend (new terminal):

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 and sign in. Vite proxies `/api` (including the WebSocket) to port 8000.

## Roles

| Role | Can |
|---|---|
| `super_admin` | Everything, including user management and the global audit log |
| `investigator` | Create / manage investigations and sessions, upload evidence |
| `analyst` | Read assigned investigations, verify evidence |
| `auditor` | Overview, global audit log, own profile only |

## Typical flow

1. Create an investigation with a purpose and authorization basis; activate it.
2. Create a participant session choosing the capabilities to request. Copy the portal link (shown once).
3. The participant opens the link, reads the disclosure and ticks only what they agree to. The browser still asks its own permission per device.
4. Location, recordings and photos appear live in the console. Each evidence file is hashed (SHA-256) on upload, stored read-only and gets a custody chain; use **Verify** to recompute.
5. Terminate the session, or the participant ends it; all capture stops.
6. Every action is in the append-only audit log (CSV export available).

## Tests

```powershell
cd backend
venv\Scripts\python -m pytest -q
```

Covers auth, roles, token revocation, consent gating, evidence hashing / no-overwrite, audit immutability and the integration flow.

## Layout

```
backend/   FastAPI app (app/), Alembic migrations, tests
frontend/  React console + participant portal
docs/      ngrok guide, security notes
```

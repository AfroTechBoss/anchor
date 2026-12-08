# HTTPS testing with ngrok

Browsers only allow geolocation, microphone and camera on secure origins. `localhost` counts as secure, but a phone on another network needs HTTPS, which ngrok provides.

## Setup

1. Start the backend (port 8000) and the frontend dev server (port 5173) as in the README.
2. Tunnel the **frontend only**. Vite proxies `/api` and the WebSocket to the backend, so the API and database are never exposed directly:

```powershell
ngrok http 5173
```

3. Copy the `https://<random>.ngrok-free.app` URL and add it to `backend/.env`:

```
CORS_ORIGINS=https://<random>.ngrok-free.app
```

Restart the backend. The WebSocket origin check uses the same list, so a missing entry closes live connections with code 4403.

4. Open the ngrok URL, sign in, create a session and send the portal link (it will use the ngrok origin).

## Rules

- Never tunnel PostgreSQL (port 5432). docker-compose binds it to 127.0.0.1 only.
- Never tunnel the backend port directly; go through the frontend proxy.
- Use development credentials only. Never production data or secrets in a tunnel.
- `ALLOW_REGISTRATION` stays `false`; admin accounts are created with `python -m app.cli create-admin`.
- Stop the tunnel when you are done. Each new ngrok URL must be added to `CORS_ORIGINS` again; remove old ones.
- Vite's `server.allowedHosts` already accepts `.ngrok-free.app` / `.ngrok.app` hosts.

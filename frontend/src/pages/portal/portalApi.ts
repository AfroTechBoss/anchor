import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from "axios";
import { API_BASE } from "../../lib/api";

/**
 * Participant-side API client. It only ever talks to Anchor's own API and carries the
 * session token in a header (never in a URL). Diagnostics record metadata about these
 * calls only: path, method, status, duration and outcome. No payloads, no headers.
 */
export interface DiagRecord {
  kind: "http" | "websocket" | "upload";
  endpoint: string;
  method: string | null;
  status_code: number | null;
  duration_ms: number | null;
  outcome: "ok" | "http_error" | "network_failure" | "upload_failure" | "ws_open" | "ws_closed" | "ws_error";
  recorded_at: string;
}

type Timed = InternalAxiosRequestConfig & { _t0?: number };

export function createPortalClient(sessionId: string, token: string) {
  const http: AxiosInstance = axios.create({ baseURL: API_BASE, timeout: 60_000 });
  const queue: DiagRecord[] = [];
  let diagEnabled = false;
  const diagPath = `/sessions/${sessionId}/diagnostics`;

  const push = (r: DiagRecord) => {
    if (diagEnabled && queue.length < 200) queue.push(r);
  };
  // Strip ids from the recorded path so records describe the endpoint, not identifiers.
  const clean = (url = "") => url.split("?")[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "{id}");

  http.interceptors.request.use((cfg: Timed) => {
    cfg.headers.set("X-Session-Token", token);
    cfg._t0 = performance.now();
    return cfg;
  });
  http.interceptors.response.use(
    (res) => {
      const cfg = res.config as Timed;
      if (cfg.url !== diagPath)
        push({
          kind: cfg.data instanceof FormData ? "upload" : "http",
          endpoint: clean(cfg.url),
          method: (cfg.method ?? "get").toUpperCase(),
          status_code: res.status,
          duration_ms: cfg._t0 ? Math.round(performance.now() - cfg._t0) : null,
          outcome: "ok",
          recorded_at: new Date().toISOString(),
        });
      return res;
    },
    (err) => {
      const cfg = (err.config ?? {}) as Timed;
      if (cfg.url !== diagPath) {
        const upload = cfg.data instanceof FormData;
        push({
          kind: upload ? "upload" : "http",
          endpoint: clean(cfg.url),
          method: (cfg.method ?? "get").toUpperCase(),
          status_code: err.response?.status ?? null,
          duration_ms: cfg._t0 ? Math.round(performance.now() - cfg._t0) : null,
          outcome: upload ? "upload_failure" : err.response ? "http_error" : "network_failure",
          recorded_at: new Date().toISOString(),
        });
      }
      return Promise.reject(err);
    },
  );

  return {
    http,
    recordWs: (outcome: DiagRecord["outcome"]) =>
      push({ kind: "websocket", endpoint: "/ws", method: null, status_code: null, duration_ms: null, outcome, recorded_at: new Date().toISOString() }),
    setDiagnostics: (on: boolean) => {
      diagEnabled = on;
      if (!on) queue.length = 0;
    },
    async flush() {
      if (!diagEnabled || queue.length === 0) return;
      const records = queue.splice(0, queue.length);
      try {
        await http.post(diagPath, { records });
      } catch {
        /* dropped: diagnostics are best-effort and never retried with payloads */
      }
    },
  };
}

export type PortalClient = ReturnType<typeof createPortalClient>;

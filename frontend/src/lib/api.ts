import axios, { AxiosError, type AxiosInstance } from "axios";

export const API_BASE = "/api/v1";
const TOKEN_KEY = "anchor.access_token";

// Investigator tokens live in sessionStorage: short-lived, scoped to the tab, gone when it closes.
export const tokenStore = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (t: string) => sessionStorage.setItem(TOKEN_KEY, t),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

export const api: AxiosInstance = axios.create({ baseURL: API_BASE, timeout: 30_000 });
api.interceptors.request.use((cfg) => {
  const t = tokenStore.get();
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});
api.interceptors.response.use(undefined, (err: AxiosError) => {
  if (err.response?.status === 401 && tokenStore.get()) {
    tokenStore.clear();
    window.dispatchEvent(new Event("anchor:logged-out"));
  }
  return Promise.reject(err);
});

/** Extract the `{error:{message,request_id}}` envelope into one readable line. */
export function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const e = (err.response?.data as { error?: { message?: string; request_id?: string } } | undefined)?.error;
    if (e?.message) return e.request_id ? `${e.message} (request ${e.request_id})` : e.message;
    if (!err.response) return "Network error: the Anchor API could not be reached.";
    return `Request failed with status ${err.response.status}`;
  }
  return err instanceof Error ? err.message : String(err);
}

export function wsUrl(): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}${API_BASE}/ws`;
}

/** Download evidence with the bearer header and hand it to the browser as a file. */
export async function downloadEvidence(id: string, filename: string) {
  const r = await api.get(`/evidence/${id}/download`, { responseType: "blob" });
  const url = URL.createObjectURL(r.data as Blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function evidenceObjectUrl(id: string): Promise<string> {
  const r = await api.get(`/evidence/${id}/download`, { responseType: "blob" });
  return URL.createObjectURL(r.data as Blob);
}

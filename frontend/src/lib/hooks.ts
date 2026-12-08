import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, tokenStore, wsUrl } from "./api";
import type { Investigation } from "./types";

/** GET a resource and expose {data, error, loading, reload}. Pass null to skip. */
export function useFetch<T>(url: string | null, params?: Record<string, unknown>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const key = JSON.stringify(params ?? {});
  const reload = useCallback(async () => {
    if (!url) { setData(null); return; }
    setLoading(true);
    try { setData((await api.get<T>(url, { params })).data); setError(null); }
    catch (e) { setError(errorMessage(e)); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

/** Subscribe to an investigation's live channel; calls onEvent for every published event. */
export function useLiveInvestigation(investigationId: string | null, onEvent: (type: string, data: unknown) => void) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!investigationId) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let retry: ReturnType<typeof setTimeout>;
    let ping: ReturnType<typeof setInterval>;
    const open = () => {
      ws = new WebSocket(wsUrl());
      ws.onopen = () => ws?.send(JSON.stringify({ token: tokenStore.get(), investigation_id: investigationId }));
      ws.onmessage = (m) => {
        if (m.data === "pong") return;
        try {
          const msg = JSON.parse(m.data);
          if (msg.type === "ready") { setConnected(true); return; }
          cb.current(msg.type, msg.data);
        } catch { /* ignore malformed frames */ }
      };
      ws.onclose = (e) => {
        setConnected(false);
        if (!closed && e.code !== 4401 && e.code !== 4403) retry = setTimeout(open, 3000);
      };
      ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send("ping"), 25_000);
    };
    open();
    return () => { closed = true; clearTimeout(retry); clearInterval(ping); ws?.close(); };
  }, [investigationId]);
  return connected;
}

const SEL_KEY = "anchor.selected_investigation";

/** The investigation selected in the console header, shared across pages. */
export function useSelectedInvestigation() {
  const list = useFetch<Investigation[]>("/investigations");
  const [selected, setSelectedState] = useState<string | null>(() => localStorage.getItem(SEL_KEY));
  const setSelected = (id: string | null) => {
    if (id) localStorage.setItem(SEL_KEY, id); else localStorage.removeItem(SEL_KEY);
    setSelectedState(id);
    window.dispatchEvent(new CustomEvent("anchor:investigation", { detail: id }));
  };
  useEffect(() => {
    const h = (e: Event) => setSelectedState((e as CustomEvent<string | null>).detail);
    window.addEventListener("anchor:investigation", h);
    return () => window.removeEventListener("anchor:investigation", h);
  }, []);
  useEffect(() => {
    if (list.data && list.data.length && !list.data.some((i) => i.id === selected)) setSelected(list.data[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data]);
  const current = list.data?.find((i) => i.id === selected) ?? null;
  return { investigations: list.data ?? [], selected: current, setSelected, reloadList: list.reload };
}

export const fmt = {
  dt: (s: string | null | undefined) => (s ? new Date(s).toLocaleString() : "—"),
  bytes: (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`),
  hash: (h: string) => `${h.slice(0, 12)}…${h.slice(-6)}`,
};

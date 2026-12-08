import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, tokenStore, wsUrl } from "./api";
import type { Investigation } from "./types";

type LiveListener = (type: string, data: unknown) => void;
type Conn = { holders: number; listeners: Set<LiveListener>; status: Set<(c: boolean) => void>; connected: boolean; stop: () => void; idle?: ReturnType<typeof setTimeout> };

/** Every live event from every open investigation channel, plus "live.resync" after a reconnect. */
const anyListeners = new Set<LiveListener>();
const conns = new Map<string, Conn>();

function connect(investigationId: string): Conn {
  const c: Conn = { holders: 0, listeners: new Set(), status: new Set(), connected: false, stop: () => {} };
  let ws: WebSocket | null = null;
  let closed = false;
  let everReady = false;
  let retry: ReturnType<typeof setTimeout>;
  let ping: ReturnType<typeof setInterval>;
  const setConnected = (v: boolean) => { c.connected = v; c.status.forEach((f) => f(v)); };
  const emit = (type: string, data: unknown) => {
    c.listeners.forEach((f) => f(type, data));
    anyListeners.forEach((f) => f(type, data));
  };
  const open = () => {
    ws = new WebSocket(wsUrl());
    ws.onopen = () => ws?.send(JSON.stringify({ token: tokenStore.get(), investigation_id: investigationId }));
    ws.onmessage = (m) => {
      if (m.data === "pong") return;
      try {
        const msg = JSON.parse(m.data);
        if (msg.type === "ready") {
          setConnected(true);
          if (everReady) emit("live.resync", null); // events may have been missed while disconnected
          everReady = true;
          return;
        }
        emit(msg.type, msg.data);
      } catch { /* ignore malformed frames */ }
    };
    ws.onclose = (e) => {
      clearInterval(ping);
      setConnected(false);
      if (!closed && e.code !== 4401 && e.code !== 4403) retry = setTimeout(open, 3000);
    };
    ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send("ping"), 25_000);
  };
  open();
  c.stop = () => { closed = true; clearTimeout(retry); clearInterval(ping); ws?.close(); };
  return c;
}

/** Subscribe to an investigation's live channel. One socket per investigation is shared by all callers. */
export function useLiveInvestigation(investigationId: string | null, onEvent?: LiveListener) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!investigationId) return;
    let c = conns.get(investigationId);
    if (!c) { c = connect(investigationId); conns.set(investigationId, c); }
    clearTimeout(c.idle);
    c.holders++;
    const listener: LiveListener = (t, d) => cb.current?.(t, d);
    c.listeners.add(listener);
    c.status.add(setConnected);
    setConnected(c.connected);
    const conn = c;
    return () => {
      conn.listeners.delete(listener);
      conn.status.delete(setConnected);
      if (--conn.holders === 0) {
        // Linger briefly so navigating between pages doesn't tear the socket down and rebuild it.
        conn.idle = setTimeout(() => { if (conn.holders === 0) { conn.stop(); conns.delete(investigationId); } }, 5000);
      }
    };
  }, [investigationId]);
  return connected;
}

/** Hear live events from any investigation channel currently open in this tab. */
export function useLiveAny(onEvent: LiveListener) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    const l: LiveListener = (t, d) => cb.current(t, d);
    anyListeners.add(l);
    return () => { anyListeners.delete(l); };
  }, []);
}

type FetchOpts = {
  /** Reload when a live event arrives: true for any event, or a list of event-type prefixes. */
  live?: boolean | string[];
  /** Also re-fetch every N ms (for data that changes without a live event). */
  poll?: number;
};

/** GET a resource and expose {data, error, loading, reload}. Pass null to skip.
 *  Re-fetches quietly when the tab regains focus, on matching live events, and on an optional poll. */
export function useFetch<T>(url: string | null, params?: Record<string, unknown>, opts: FetchOpts = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const key = JSON.stringify(params ?? {});
  const seq = useRef(0);
  const load = useCallback(async (quiet: boolean) => {
    if (!url) { setData(null); return; }
    const mine = ++seq.current;
    if (!quiet) setLoading(true);
    try {
      const r = await api.get<T>(url, { params });
      if (mine === seq.current) { setData(r.data); setError(null); }
    } catch (e) { if (mine === seq.current && !quiet) setError(errorMessage(e)); }
    finally { if (!quiet) setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key]);
  const reload = useCallback(() => load(false), [load]);
  useEffect(() => { load(false); }, [load]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") load(true); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const t = opts.poll ? setInterval(refresh, opts.poll) : undefined;
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); clearInterval(t); };
  }, [load, opts.poll]);

  const live = opts.live;
  useLiveAny((type) => {
    if (!live) return;
    if (type === "live.resync" || live === true || live.some((p) => type.startsWith(p))) load(true);
  });
  return { data, error, loading, reload, setData };
}

const SEL_KEY = "anchor.selected_investigation";

/** The investigation selected in the console header, shared across pages. */
export function useSelectedInvestigation() {
  const list = useFetch<Investigation[]>("/investigations", undefined, { live: ["investigation."], poll: 30_000 });
  const [selected, setSelectedState] = useState<string | null>(() => localStorage.getItem(SEL_KEY));
  const setSelected = (id: string | null) => {
    if (id) localStorage.setItem(SEL_KEY, id); else localStorage.removeItem(SEL_KEY);
    setSelectedState(id);
    window.dispatchEvent(new CustomEvent("anchor:investigation", { detail: id }));
  };
  useEffect(() => {
    const h = (e: Event) => setSelectedState((e as CustomEvent<string | null>).detail);
    const r = () => list.reload();
    window.addEventListener("anchor:investigation", h);
    window.addEventListener("anchor:investigations-changed", r);
    return () => { window.removeEventListener("anchor:investigation", h); window.removeEventListener("anchor:investigations-changed", r); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (list.data && list.data.length && !list.data.some((i) => i.id === selected)) setSelected(list.data[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data]);
  const current = list.data?.find((i) => i.id === selected) ?? null;
  return { investigations: list.data ?? [], selected: current, setSelected, reloadList: () => window.dispatchEvent(new Event("anchor:investigations-changed")) };
}

export const fmt = {
  dt: (s: string | null | undefined) => (s ? new Date(s).toLocaleString() : "—"),
  bytes: (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`),
  hash: (h: string) => `${h.slice(0, 12)}…${h.slice(-6)}`,
};

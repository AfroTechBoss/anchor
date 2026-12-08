import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { errorMessage, wsUrl } from "../../lib/api";
import type { Capability, PortalInfo, SessionStatus } from "../../lib/types";
import { createPortalClient, type PortalClient } from "./portalApi";

const LABELS: Record<Capability, { title: string; what: string }> = {
  geolocation: { title: "Location", what: "Your browser-reported position and its accuracy radius, sent periodically while this page is open." },
  microphone: { title: "Microphone", what: "Audio recordings you start yourself. A red indicator and timer are shown while recording." },
  camera: { title: "Camera", what: "Photos or videos you capture with a visible preview. Optional interval photos show a countdown." },
  network_diagnostics: { title: "Network diagnostics", what: "Timing and status of this page's own requests to Anchor. No other traffic is inspected." },
};

function readToken(sessionId: string): string | null {
  const key = `anchor.portal.${sessionId}`;
  const m = location.hash.match(/t=([^&#]+)/);
  if (m) {
    sessionStorage.setItem(key, decodeURIComponent(m[1]));
    history.replaceState(null, "", location.pathname); // remove the token from the address bar
  }
  return sessionStorage.getItem(key);
}

const box = "rounded-md border border-slate-800 bg-slate-900/80 p-5";
const btn = "min-h-11 rounded px-4 py-2.5 text-sm font-medium transition-colors disabled:opacity-40";
const primary = `${btn} bg-cyan-400 text-slate-950 hover:bg-cyan-300`;
const ghost = `${btn} border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800`;
const danger = `${btn} border border-rose-500/40 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25`;

export default function Portal() {
  const { sessionId = "" } = useParams();
  const token = useMemo(() => readToken(sessionId), [sessionId]);
  const client = useMemo(() => (token ? createPortalClient(sessionId, token) : null), [sessionId, token]);
  const [info, setInfo] = useState<PortalInfo | null>(null);
  const [ended, setEnded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<Partial<Record<Capability, boolean>>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!client) return;
    try {
      const r = await client.http.get<PortalInfo>(`/sessions/${sessionId}/portal`);
      setInfo(r.data);
      if (["terminated", "expired"].includes(r.data.status)) setEnded(`This session is ${r.data.status}.`);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [client, sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const authorized = new Set(info?.authorized_capabilities ?? []);
  const active = !ended && authorized.size > 0;

  // Diagnostics: only when consented, flushed in batches.
  useEffect(() => {
    if (!client) return;
    const on = active && authorized.has("network_diagnostics");
    client.setDiagnostics(on);
    if (!on) return;
    const t = setInterval(() => void client.flush(), 15_000);
    return () => {
      clearInterval(t);
      void client.flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, active, info?.authorized_capabilities.join(",")]);

  // Live channel + status polling fallback.
  useEffect(() => {
    if (!client || !token || ended || !info) return;
    let ws: WebSocket | null = null;
    let closed = false;
    const connect = () => {
      ws = new WebSocket(wsUrl());
      ws.onopen = () => {
        client.recordWs("ws_open");
        ws?.send(JSON.stringify({ session_id: sessionId, token }));
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data as string) as { type: string };
        if (msg.type === "session.terminated") setEnded("The investigator ended this session. All capture has stopped.");
        else if (msg.type === "consent.withdrawn" || msg.type === "consent.recorded") void load();
      };
      ws.onerror = () => client.recordWs("ws_error");
      ws.onclose = () => {
        client.recordWs("ws_closed");
        if (!closed) setTimeout(connect, 5_000);
      };
    };
    connect();
    const ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "ping" })), 25_000);
    const poll = setInterval(async () => {
      try {
        const s = (await client.http.get<SessionStatus>(`/sessions/${sessionId}/status`)).data;
        if (s.terminated || !s.investigation_active || s.status === "expired")
          setEnded(s.termination_reason ? `Session ended: ${s.termination_reason}` : "This session has ended.");
      } catch {
        /* recorded by diagnostics */
      }
    }, 30_000);
    return () => {
      closed = true;
      clearInterval(ping);
      clearInterval(poll);
      ws?.close();
    };
  }, [client, token, sessionId, ended, info, load]);

  if (!token) return <Shell><p className="text-red-300">This link is missing its access token. Ask the investigator for a new link.</p></Shell>;
  if (error && !info) return <Shell><p className="text-red-300">{error}</p></Shell>;
  if (!info || !client) return <Shell><p className="text-slate-400">Loading…</p></Shell>;

  const submitConsent = async () => {
    setBusy(true);
    setError(null);
    try {
      const permissions = Object.fromEntries(info.requested_capabilities.map((c) => [c, !!choices[c]]));
      await client.http.post(`/sessions/${sessionId}/consent`, { permissions, consent_version: info.consent_version });
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (capability: Capability) => {
    try {
      await client.http.post(`/sessions/${sessionId}/withdraw`, { capability });
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const endSession = async () => {
    if (!confirm("End this session? All capture will stop and the link will stop working.")) return;
    try {
      await client.http.post(`/sessions/${sessionId}/terminate`, { reason: "Ended by participant" });
    } catch (e) {
      setError(errorMessage(e));
    }
    setEnded("You ended this session. All capture has stopped.");
  };

  return (
    <Shell>
      <section className={box}>
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-cyan-400">Investigation</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-50">{info.investigation_title}</h2>
        <p className="mt-1 font-mono text-[11px] text-slate-500">Ref {info.investigation_reference} · link expires {new Date(info.expires_at).toLocaleString()}</p>
        <dl className="mt-3 space-y-2 text-sm">
          <Fact k="Purpose" v={info.investigation_purpose} />
          <Fact k="Operator" v={info.operator_name} />
          <Fact k="Authorization basis" v={info.authorization_basis} />
        </dl>
        <p className="mt-3 text-xs text-slate-400">
          Nothing is collected until you agree below. Your browser will still ask for its own permission for each device, and you can
          withdraw any permission or end the session at any time.
        </p>
      </section>

      {error && <p className="rounded border border-red-800 bg-red-950/60 p-2 text-sm text-red-200">{error}</p>}

      {ended ? (
        <section className={box}><p className="text-amber-300">{ended}</p></section>
      ) : authorized.size === 0 ? (
        <section className={box}>
          <h3 className="mb-4 flex items-baseline justify-between font-semibold text-slate-50">Your consent <span className="font-mono text-[10px] font-normal uppercase tracking-[0.16em] text-slate-500">v{info.consent_version}</span></h3>
          {info.requested_capabilities.map((c) => (
            <label key={c} className="mb-2 flex cursor-pointer items-start gap-3 rounded border border-slate-800 p-3 text-sm transition-colors hover:border-slate-600 has-[:checked]:border-cyan-400/50 has-[:checked]:bg-cyan-400/5">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#2843d0]" checked={!!choices[c]} onChange={(e) => setChoices({ ...choices, [c]: e.target.checked })} />
              <span><b className="font-medium text-slate-100">{LABELS[c].title}</b><br /><span className="text-slate-400">{LABELS[c].what}</span></span>
            </label>
          ))}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className={primary} disabled={busy} onClick={submitConsent}>Save my choices</button>
            <button className={ghost} onClick={endSession}>Decline and end</button>
          </div>
        </section>
      ) : (
        <>
          {authorized.has("geolocation") && <LocationPanel client={client} sessionId={sessionId} interval={info.location_interval_seconds} onWithdraw={() => withdraw("geolocation")} />}
          {authorized.has("microphone") && <AudioPanel client={client} sessionId={sessionId} max={info.max_audio_seconds} onWithdraw={() => withdraw("microphone")} />}
          {authorized.has("camera") && <CameraPanel client={client} sessionId={sessionId} interval={info.camera_interval_seconds} onWithdraw={() => withdraw("camera")} />}
          {authorized.has("network_diagnostics") && (
            <section className={box}>
              <Header title="Network diagnostics" on onWithdraw={() => withdraw("network_diagnostics")} />
              <p className="text-sm text-slate-400">Recording timing and status of this page's own requests to Anchor only.</p>
            </section>
          )}
          <button className={danger} onClick={endSession}>End session</button>
        </>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen text-slate-100">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur"><span className="text-sm font-semibold tracking-[0.2em] text-slate-50">ANCHOR</span><span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500">Participant portal</span></header>
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-6">{children}</main>
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string | null }) {
  return <div><dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">{k}</dt><dd>{v || "Not provided"}</dd></div>;
}

function Header({ title, on, onWithdraw }: { title: string; on: boolean; onWithdraw: () => void }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="font-semibold text-slate-50">{title} {on && <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-rose-400">● active</span>}</h3>
      <button className={ghost} onClick={onWithdraw}>Withdraw</button>
    </div>
  );
}

type PanelProps = { client: PortalClient; sessionId: string; onWithdraw: () => void };

async function uploadEvidence(client: PortalClient, sessionId: string, blob: Blob, type: "audio" | "image" | "video", name: string, extra: Record<string, string> = {}) {
  const fd = new FormData();
  fd.append("file", blob, name);
  fd.append("evidence_type", type);
  fd.append("session_id", sessionId);
  fd.append("acquired_at", new Date().toISOString());
  fd.append("client_upload_id", crypto.randomUUID());
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  await client.http.post("/evidence", fd);
}

function LocationPanel({ client, sessionId, interval, onWithdraw }: PanelProps & { interval: number }) {
  const [last, setLast] = useState<GeolocationPosition | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!("geolocation" in navigator)) return setMsg("This browser does not support location.");
    let lastSent = 0;
    const id = navigator.geolocation.watchPosition(
      async (p) => {
        setLast(p);
        if (Date.now() - lastSent < interval * 1000) return;
        lastSent = Date.now();
        try {
          await client.http.post(`/sessions/${sessionId}/location`, {
            latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy,
            altitude: p.coords.altitude, captured_at: new Date(p.timestamp).toISOString(),
          });
          setMsg(null);
        } catch (e) {
          setMsg(errorMessage(e));
        }
      },
      (err) => setMsg(err.code === err.PERMISSION_DENIED ? "Location permission was denied in the browser." : err.message),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [client, sessionId, interval]);
  return (
    <section className={box}>
      <Header title="Location" on={!!last} onWithdraw={onWithdraw} />
      {last && <p className="text-sm">Sharing approximately (±{Math.round(last.coords.accuracy)} m, as reported by your browser), every {interval}s.</p>}
      {msg && <p className="text-sm text-amber-300">{msg}</p>}
    </section>
  );
}

function AudioPanel({ client, sessionId, max, onWithdraw }: PanelProps & { max: number }) {
  const [secs, setSecs] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<number>();

  const stop = () => {
    if (rec.current?.state === "recording") rec.current.stop();
  };
  useEffect(() => stop, []);

  const start = async () => {
    setMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const t0 = Date.now();
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = async () => {
        clearInterval(timer.current);
        stream.getTracks().forEach((t) => t.stop());
        setSecs(null);
        const blob = new Blob(chunks, { type: r.mimeType || "audio/webm" });
        try {
          setMsg("Uploading…");
          await uploadEvidence(client, sessionId, blob, "audio", `audio-${Date.now()}.webm`, { duration_seconds: String(Math.round((Date.now() - t0) / 1000)) });
          setMsg("Recording uploaded.");
        } catch (e) {
          setMsg(errorMessage(e));
        }
      };
      r.start(1000);
      rec.current = r;
      setSecs(0);
      timer.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000);
        setSecs(s);
        if (s >= max) stop();
      }, 250);
    } catch (e) {
      setMsg(e instanceof DOMException && e.name === "NotAllowedError" ? "Microphone permission was denied in the browser." : errorMessage(e));
    }
  };

  return (
    <section className={box}>
      <Header title="Microphone" on={secs !== null} onWithdraw={() => { stop(); onWithdraw(); }} />
      {secs !== null ? (
        <div className="flex items-center gap-3">
          <span className="animate-pulse font-mono text-red-400">● REC {secs}s / {max}s</span>
          <button className={danger} onClick={stop}>Stop</button>
        </div>
      ) : (
        <button className={primary} onClick={start}>Start recording</button>
      )}
      {msg && <p className="mt-2 text-sm text-slate-300">{msg}</p>}
    </section>
  );
}

function CameraPanel({ client, sessionId, interval, onWithdraw }: PanelProps & { interval: number | null }) {
  const [facing, setFacing] = useState<"user" | "environment">("environment");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [recording, setRecording] = useState(false);
  const [auto, setAuto] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const rec = useRef<MediaRecorder | null>(null);

  const close = useCallback(() => {
    rec.current?.state === "recording" && rec.current.stop();
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
    setAuto(false);
  }, [stream]);
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  const open = async () => {
    setMsg(null);
    try {
      stream?.getTracks().forEach((t) => t.stop());
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
      setStream(s);
      if (video.current) video.current.srcObject = s;
    } catch (e) {
      setMsg(e instanceof DOMException && e.name === "NotAllowedError" ? "Camera permission was denied in the browser." : errorMessage(e));
    }
  };
  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
  }, [stream]);

  const photo = useCallback(async () => {
    const v = video.current;
    if (!v || !stream) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
    if (!blob) return;
    try {
      await uploadEvidence(client, sessionId, blob, "image", `photo-${Date.now()}.jpg`, { camera_facing: facing });
      setMsg("Photo uploaded.");
    } catch (e) {
      setMsg(errorMessage(e));
    }
  }, [client, sessionId, facing, stream]);

  const toggleVideo = () => {
    if (!stream) return;
    if (recording) return rec.current?.stop();
    const r = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const t0 = Date.now();
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = async () => {
      setRecording(false);
      try {
        await uploadEvidence(client, sessionId, new Blob(chunks, { type: r.mimeType || "video/webm" }), "video", `video-${Date.now()}.webm`, {
          camera_facing: facing, duration_seconds: String(Math.round((Date.now() - t0) / 1000)),
        });
        setMsg("Video uploaded.");
      } catch (e) {
        setMsg(errorMessage(e));
      }
    };
    r.start(1000);
    rec.current = r;
    setRecording(true);
  };

  // Interval photos, only while the participant has switched them on, with a visible countdown.
  useEffect(() => {
    if (!auto || !interval || !stream) return setCountdown(null);
    let left = interval;
    setCountdown(left);
    const t = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        void photo();
        left = interval;
      }
      setCountdown(left);
    }, 1000);
    return () => clearInterval(t);
  }, [auto, interval, stream, photo]);

  return (
    <section className={box}>
      <Header title="Camera" on={!!stream} onWithdraw={() => { close(); onWithdraw(); }} />
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <select className="min-h-11 rounded border border-slate-700 bg-slate-950 px-3 py-2" value={facing} disabled={!!stream} onChange={(e) => setFacing(e.target.value as "user" | "environment")}>
          <option value="environment">Rear camera</option>
          <option value="user">Front camera</option>
        </select>
        {!stream ? <button className={primary} onClick={open}>Open camera</button> : <button className={ghost} onClick={close}>Close camera</button>}
        {stream && <button className={primary} onClick={photo} disabled={recording}>Take photo</button>}
        {stream && <button className={recording ? danger : ghost} onClick={toggleVideo}>{recording ? "Stop video" : "Record video"}</button>}
        {stream && interval && (
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Photo every {interval}s
          </label>
        )}
      </div>
      <video ref={video} autoPlay playsInline muted className={`w-full rounded bg-black ${stream ? "" : "hidden"}`} />
      {recording && <p className="mt-1 animate-pulse font-mono text-sm text-red-400">● REC video</p>}
      {countdown !== null && <p className="mt-1 text-sm text-amber-300">Next photo in {countdown}s</p>}
      <p className="mt-2 text-xs text-slate-500">One camera at a time. Using front and rear cameras together depends on your device and browser and is not guaranteed.</p>
      {msg && <p className="mt-1 text-sm text-slate-300">{msg}</p>}
    </section>
  );
}

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { NeedsCase } from "../../components/Layout";
import { Badge, Card, Empty, ErrorBox, Select, Stat, Table, Td } from "../../components/ui";
import { fmt, useFetch, useLiveInvestigation } from "../../lib/hooks";
import type { Diagnostic, Session } from "../../lib/types";

export default function Diagnostics() {
  return (
    <>
      <h1 className="text-xl font-semibold">Network Diagnostics</h1>
      <p className="text-xs text-slate-500">Covers only the portal's own requests to Anchor (path, status, timing). Other browser traffic and other applications are never inspected.</p>
      <NeedsCase>{(id) => <DiagFor invId={id} />}</NeedsCase>
    </>
  );
}

function DiagFor({ invId }: { invId: string }) {
  const [sessionId, setSessionId] = useState("");
  const sessions = useFetch<Session[]>(`/investigations/${invId}/sessions`);
  const list = useFetch<Diagnostic[]>(`/investigations/${invId}/diagnostics`, sessionId ? { session_id: sessionId } : undefined);
  useLiveInvestigation(invId, (t) => { if (t === "diagnostics.received") list.reload(); });
  const rows = list.data ?? [];
  const timed = rows.filter((r) => r.duration_ms != null);
  const failures = rows.filter((r) => !["ok", "ws_open", "ws_closed"].includes(r.outcome)).length;
  const avg = timed.length ? Math.round(timed.reduce((a, r) => a + (r.duration_ms ?? 0), 0) / timed.length) : 0;
  const chart = [...timed].sort((a, b) => a.recorded_at.localeCompare(b.recorded_at)).slice(-100)
    .map((r) => ({ t: new Date(r.recorded_at).toLocaleTimeString(), ms: Math.round(r.duration_ms ?? 0) }));
  return (
    <>
      <Select className="max-w-xs" value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
        <option value="">All sessions</option>
        {sessions.data?.map((s) => <option key={s.id} value={s.id}>{s.participant_reference}</option>)}
      </Select>
      <ErrorBox error={list.error} />
      <div className="grid grid-cols-3 gap-4">
        <Stat label="Records" value={rows.length} />
        <Stat label="Avg latency" value={`${avg} ms`} />
        <Stat label="Failures" value={failures} alert={failures > 0} />
      </div>
      <Card title="Request latency (last 100)">
        <div className="h-56">
          <ResponsiveContainer>
            <LineChart data={chart}>
              <CartesianGrid stroke="#202624" />
              <XAxis dataKey="t" stroke="#5f6864" fontSize={10} />
              <YAxis stroke="#5f6864" fontSize={10} unit="ms" />
              <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)", stroke: "#2f3633" }} contentStyle={{ background: "#151a18", border: "1px solid #2f3633", borderRadius: 4, fontSize: 12 }} itemStyle={{ color: "#cdd3d0" }} labelStyle={{ color: "#838c88" }} />
              <Line type="monotone" dataKey="ms" stroke="#b3e635" dot={false} strokeWidth={1.5} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card title="Records">
        {!rows.length ? <Empty>No diagnostics yet.</Empty> : (
          <Table head={["Recorded", "Kind", "Method", "Endpoint", "Status", "Duration", "Outcome"]}>
            {rows.slice(0, 300).map((r) => (
              <tr key={r.id}>
                <Td>{fmt.dt(r.recorded_at)}</Td><Td>{r.kind}</Td><Td mono>{r.method ?? "—"}</Td><Td mono>{r.endpoint}</Td>
                <Td mono>{r.status_code ?? "—"}</Td><Td mono>{r.duration_ms != null ? `${Math.round(r.duration_ms)} ms` : "—"}</Td>
                <Td><Badge value={r.outcome} /></Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}

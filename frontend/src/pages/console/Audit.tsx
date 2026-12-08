import { useState } from "react";
import { Button, Card, Empty, ErrorBox, Input, Table, Td } from "../../components/ui";
import { useAuth } from "../../lib/auth";
import { fmt, useFetch, useSelectedInvestigation } from "../../lib/hooks";
import type { AuditEvent } from "../../lib/types";

export default function Audit() {
  const { hasRole } = useAuth();
  const global = hasRole("auditor", "super_admin");
  return (
    <>
      <h1 className="text-xl font-semibold">Audit Logs</h1>
      <p className="text-xs text-slate-500">Append-only. Records cannot be edited or deleted, including by administrators. Credentials, tokens and captured content are never logged.</p>
      {global ? <GlobalAudit /> : <CaseAudit />}
    </>
  );
}

function GlobalAudit() {
  const [f, setF] = useState({ event_type: "", since: "", until: "" });
  const [applied, setApplied] = useState(f);
  const params: Record<string, string | number> = { limit: 500 };
  if (applied.event_type) params.event_type = applied.event_type;
  if (applied.since) params.since = new Date(applied.since).toISOString();
  if (applied.until) params.until = new Date(applied.until).toISOString();
  const list = useFetch<AuditEvent[]>("/audit/events", params, { live: true, poll: 15_000 });
  return (
    <Card title="All events" actions={<>
      <Input placeholder="event type prefix, e.g. evidence." value={f.event_type} onChange={(e) => setF({ ...f, event_type: e.target.value })} className="w-56" />
      <Input type="datetime-local" value={f.since} onChange={(e) => setF({ ...f, since: e.target.value })} className="w-48" />
      <Input type="datetime-local" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} className="w-48" />
      <Button onClick={() => setApplied(f)}>Filter</Button>
      <Button variant="ghost" onClick={() => exportCsv(list.data ?? [])}>Export CSV</Button>
    </>}>
      <ErrorBox error={list.error} />
      <AuditTable rows={list.data ?? []} />
    </Card>
  );
}

function CaseAudit() {
  const { selected } = useSelectedInvestigation();
  const list = useFetch<AuditEvent[]>(selected ? `/investigations/${selected.id}/audit` : null, undefined, { live: true, poll: 15_000 });
  if (!selected) return <p className="text-slate-500">Select an investigation.</p>;
  return (
    <Card title={`Case audit — ${selected.reference}`} actions={<Button variant="ghost" onClick={() => exportCsv(list.data ?? [])}>Export CSV</Button>}>
      <ErrorBox error={list.error} />
      <AuditTable rows={list.data ?? []} />
    </Card>
  );
}

function AuditTable({ rows }: { rows: AuditEvent[] }) {
  if (!rows.length) return <Empty>No events.</Empty>;
  return (
    <Table head={["Time", "Event", "Actor", "IP", "Request", "Details"]}>
      {rows.map((e) => (
        <tr key={e.id}>
          <Td>{fmt.dt(e.created_at)}</Td>
          <Td mono>{e.event_type}</Td>
          <Td>{e.actor_label ?? "—"}<div className="text-[11px] text-slate-500">{e.actor_type}</div></Td>
          <Td mono>{e.ip_address ?? "—"}</Td>
          <Td mono>{e.request_id?.slice(0, 8) ?? "—"}</Td>
          <Td>{Object.keys(e.event_data ?? {}).length ? <code className="text-[11px] text-slate-400">{JSON.stringify(e.event_data)}</code> : "—"}</Td>
        </tr>
      ))}
    </Table>
  );
}

function exportCsv(rows: AuditEvent[]) {
  const cols: (keyof AuditEvent)[] = ["created_at", "event_type", "actor_type", "actor_label", "actor_id", "investigation_id", "session_id", "ip_address", "request_id", "event_data"];
  const esc = (v: unknown) => `"${String(typeof v === "object" && v !== null ? JSON.stringify(v) : v ?? "").replace(/"/g, '""')}"`;
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `anchor-audit-${Date.now()}.csv` });
  a.click();
}

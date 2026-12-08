import { useState, type FormEvent } from "react";
import { NeedsCase } from "../../components/Layout";
import { Badge, Button, Card, Empty, ErrorBox, Input, Label, Table, Td } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";
import { useAuth, WRITE_ROLES } from "../../lib/auth";
import { fmt, useFetch, useLiveInvestigation } from "../../lib/hooks";
import type { Session, SessionCreated } from "../../lib/types";

export default function Sessions() {
  return <><h1 className="text-xl font-semibold">Active Sessions</h1><NeedsCase>{(id) => <SessionsFor invId={id} />}</NeedsCase></>;
}

function SessionsFor({ invId }: { invId: string }) {
  const { hasRole } = useAuth();
  const canWrite = hasRole(...WRITE_ROLES);
  const list = useFetch<Session[]>(`/investigations/${invId}/sessions`, undefined, { live: true, poll: 30_000 });
  const live = useLiveInvestigation(invId);
  const [created, setCreated] = useState<SessionCreated | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const terminate = async (s: Session) => {
    const reason = prompt("Termination reason (audited):", "investigator_terminated");
    if (reason === null) return;
    try { await api.post(`/sessions/${s.id}/terminate`, { reason }); list.reload(); } catch (x) { setErr(errorMessage(x)); }
  };

  return (
    <>
      {created && <PortalLink s={created} onDismiss={() => setCreated(null)} />}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Participant sessions" className="xl:col-span-2"
          actions={<span className={`text-xs ${live ? "text-emerald-400" : "text-slate-500"}`}>● {live ? "live" : "offline"}</span>}>
          <ErrorBox error={err ?? list.error} />
          {!list.data?.length ? <Empty>No sessions for this case.</Empty> : (
            <Table head={["Participant", "Status", "Consented capabilities", "Last activity", "Expires", ""]}>
              {list.data.map((s) => (
                <tr key={s.id}>
                  <Td>{s.participant_reference}<div className="font-mono text-[10px] text-slate-500">{s.id}</div></Td>
                  <Td><Badge value={s.status} />{s.termination_reason && <div className="text-[11px] text-slate-500">{s.termination_reason}</div>}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {s.consents.map((c) => (
                        <span key={c.capability + c.recorded_at} title={`consent v${c.consent_version} at ${fmt.dt(c.recorded_at)}`}
                          className={`rounded px-1.5 py-0.5 text-[11px] ${c.granted && !c.withdrawn_at ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-700/40 text-slate-500 line-through"}`}>
                          {c.capability}
                        </span>
                      ))}
                      {!s.consents.length && <span className="text-xs text-slate-500">awaiting consent</span>}
                    </div>
                  </Td>
                  <Td>{fmt.dt(s.last_activity_at)}</Td>
                  <Td>{fmt.dt(s.expires_at)}</Td>
                  <Td>{canWrite && ["active", "pending_consent"].includes(s.status) && <Button variant="danger" onClick={() => terminate(s)}>Terminate</Button>}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        {canWrite && <CreateSession invId={invId} onCreated={(s) => { setCreated(s); list.reload(); }} />}
      </div>
    </>
  );
}

function CreateSession({ invId, onCreated }: { invId: string; onCreated: (s: SessionCreated) => void }) {
  const [ref, setRef] = useState("");
  const [loc, setLoc] = useState(60);
  const [cam, setCam] = useState("");
  const [ttl, setTtl] = useState(24);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.post<SessionCreated>("/sessions", {
        investigation_id: invId, participant_reference: ref, location_interval_seconds: loc,
        camera_interval_seconds: cam ? Number(cam) : null, ttl_hours: ttl,
      });
      setRef(""); setErr(null); onCreated(r.data);
    } catch (x) { setErr(errorMessage(x)); }
  };
  return (
    <Card title="New participant session">
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox error={err} />
        <p className="text-xs text-slate-500">The case must be active. The participant sees the purpose, operator and authorization basis, and chooses each capability.</p>
        <Label text="Participant reference (no personal data)"><Input value={ref} onChange={(e) => setRef(e.target.value)} required maxLength={100} /></Label>
        <Label text="Location interval (seconds, 10–3600)"><Input type="number" min={10} max={3600} value={loc} onChange={(e) => setLoc(Number(e.target.value))} /></Label>
        <Label text="Interval photo (seconds, optional, 20–3600)"><Input type="number" min={20} max={3600} value={cam} onChange={(e) => setCam(e.target.value)} placeholder="off" /></Label>
        <Label text="Link valid for (hours, 1–168)"><Input type="number" min={1} max={168} value={ttl} onChange={(e) => setTtl(Number(e.target.value))} /></Label>
        <Button className="w-full">Create session link</Button>
      </form>
    </Card>
  );
}

function PortalLink({ s, onDismiss }: { s: SessionCreated; onDismiss: () => void }) {
  // portal_path already carries the token fragment; build from the path alone so it appears exactly once.
  const url = `${location.origin}${s.portal_path.split("#")[0]}#t=${encodeURIComponent(s.access_token)}`;
  const [copied, setCopied] = useState(false);
  return (
    <Card title="Participant link — shown once" actions={<Button variant="ghost" onClick={onDismiss}>Done</Button>} className="border-amber-500/40">
      <p className="mb-2 text-sm text-amber-200">Only a hash of this token is stored. Share it with the participant over a trusted channel; it cannot be shown again.</p>
      <div className="flex gap-2">
        <Input readOnly value={url} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
        <Button onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>{copied ? "Copied" : "Copy"}</Button>
      </div>
    </Card>
  );
}

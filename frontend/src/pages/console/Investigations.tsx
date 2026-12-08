import { useState, type FormEvent } from "react";
import { Badge, Button, Card, ErrorBox, Input, Label, Select, Table, Td, Textarea } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";
import { useAuth, WRITE_ROLES } from "../../lib/auth";
import { fmt, useFetch, useLiveInvestigation, useSelectedInvestigation } from "../../lib/hooks";
import type { Assignment, Investigation, User } from "../../lib/types";

const NEXT: Record<string, string[]> = {
  draft: ["pending_authorization", "active"],
  pending_authorization: ["active", "draft"],
  active: ["suspended", "completed"],
  suspended: ["active", "completed"],
  completed: ["archived"],
  archived: [],
};

export default function Investigations() {
  const { investigations, selected, setSelected, reloadList } = useSelectedInvestigation();
  const { hasRole } = useAuth();
  const canWrite = hasRole(...WRITE_ROLES);
  return (
    <>
      <h1 className="text-xl font-semibold">Investigations</h1>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="All cases" className="xl:col-span-2">
          <Table head={["Reference", "Title", "Status", "Created", "Retention"]}>
            {investigations.map((i) => (
              <tr key={i.id} onClick={() => setSelected(i.id)} className={`cursor-pointer hover:bg-slate-800/40 ${selected?.id === i.id ? "bg-cyan-500/5" : ""}`}>
                <Td mono>{i.reference}</Td><Td>{i.title}</Td><Td><Badge value={i.status} /></Td>
                <Td>{fmt.dt(i.created_at)}</Td><Td>{i.retention_deadline ?? "—"}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        {canWrite && <CreateForm onCreated={(i) => { reloadList(); setSelected(i.id); }} />}
      </div>
      {selected && <Detail inv={selected} canWrite={canWrite} onChange={reloadList} />}
    </>
  );
}

const EMPTY = { title: "", description: "", authorization_basis: "", operator_name: "", retention_deadline: "" };

function CreateForm({ onCreated }: { onCreated: (i: Investigation) => void }) {
  const [f, setF] = useState(EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]));
      const r = await api.post<Investigation>("/investigations", body);
      setF(EMPTY); setErr(null); onCreated(r.data);
    } catch (x) { setErr(errorMessage(x)); }
  };
  return (
    <Card title="New investigation">
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox error={err} />
        <Label text="Title"><Input value={f.title} onChange={set("title")} required minLength={3} /></Label>
        <Label text="Purpose (shown to participants)"><Textarea rows={2} value={f.description} onChange={set("description")} /></Label>
        <Label text="Authorization basis (required to activate)"><Textarea rows={2} value={f.authorization_basis} onChange={set("authorization_basis")} /></Label>
        <Label text="Operator / organisation"><Input value={f.operator_name} onChange={set("operator_name")} /></Label>
        <Label text="Retention deadline"><Input type="date" value={f.retention_deadline} onChange={set("retention_deadline")} /></Label>
        <Button className="w-full">Create draft</Button>
      </form>
    </Card>
  );
}

function Detail({ inv, canWrite, onChange }: { inv: Investigation; canWrite: boolean; onChange: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const assignments = useFetch<Assignment[]>(`/investigations/${inv.id}/assignments`);
  const users = useFetch<User[]>(canWrite ? "/users" : null);
  const [pick, setPick] = useState("");
  const [editing, setEditing] = useState(false);
  const [basis, setBasis] = useState("");
  const editable = !["completed", "archived"].includes(inv.status);
  useLiveInvestigation(inv.id, (t) => { if (t.startsWith("investigation.")) onChange(); });

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); setErr(null); setNote(""); onChange(); assignments.reload(); } catch (x) { setErr(errorMessage(x)); }
  };
  const status = (s: string) => run(() => api.post(`/investigations/${inv.id}/status`, { status: s, note: note || null }));
  const close = () => { if (confirm("Close this investigation? All live sessions will be terminated.")) run(() => api.post(`/investigations/${inv.id}/close`)); };

  const facts: [string, React.ReactNode][] = [
    ["Status", <Badge value={inv.status} />], ["Operator", inv.operator_name ?? "—"], ["Created", fmt.dt(inv.created_at)],
    ["Activated", fmt.dt(inv.activated_at)], ["Closed", fmt.dt(inv.closed_at)], ["Retention until", inv.retention_deadline ?? "—"],
  ];
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card title={`${inv.reference} — ${inv.title}`} className="xl:col-span-2">
        <ErrorBox error={err} />
        <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3">
          {facts.map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <div className="mt-4 space-y-2 text-sm">
          <div><div className="text-xs text-slate-500">Purpose</div><p className="whitespace-pre-wrap">{inv.description || "—"}</p></div>
          <div><div className="flex items-center gap-2 text-xs text-slate-500">Authorization basis
              {canWrite && editable && !editing && <button className="text-cyan-400 hover:underline" onClick={() => { setBasis(inv.authorization_basis ?? ""); setEditing(true); }}>{inv.authorization_basis ? "Edit" : "Add"}</button>}</div>
            {editing ? (
              <div className="mt-1 space-y-2">
                <Textarea rows={3} value={basis} onChange={(e) => setBasis(e.target.value)} placeholder="e.g. Warrant no., signed engagement letter, legal authority" />
                <div className="flex gap-2">
                  <Button disabled={!basis.trim()} onClick={() => run(async () => { await api.patch(`/investigations/${inv.id}`, { authorization_basis: basis.trim() }); setEditing(false); })}>Save</Button>
                  <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <p className="whitespace-pre-wrap">{inv.authorization_basis || <span className="text-amber-300">Not recorded — required before activation.</span>}</p>
            )}</div>
        </div>
        {canWrite && (
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-800 pt-4">
            <Input placeholder="Status change note (audited)" value={note} onChange={(e) => setNote(e.target.value)} className="max-w-xs" />
            {NEXT[inv.status]?.map((s) => <Button key={s} variant="ghost" onClick={() => status(s)}>→ {s.replace(/_/g, " ")}</Button>)}
            {!["completed", "archived"].includes(inv.status) && <Button variant="danger" onClick={close}>Close case</Button>}
          </div>
        )}
      </Card>
      <Card title="Assigned personnel">
        <ul className="space-y-1 text-sm">
          {assignments.data?.map((a) => (
            <li key={a.user_id} className="flex items-center justify-between">
              <span>{a.full_name || a.email}</span>
              {canWrite && <button className="text-xs text-rose-300" onClick={() => run(() => api.delete(`/investigations/${inv.id}/assignments/${a.user_id}`))}>remove</button>}
            </li>
          ))}
          {!assignments.data?.length && <li className="text-slate-500">No assignments.</li>}
        </ul>
        {canWrite && users.data && (
          <div className="mt-3 flex gap-2">
            <Select value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Select user…</option>
              {users.data.filter((u) => u.is_active).map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email} ({u.roles.join(", ")})</option>)}
            </Select>
            <Button disabled={!pick} onClick={() => run(() => api.post(`/investigations/${inv.id}/assignments`, { user_id: pick }))}>Assign</Button>
          </div>
        )}
      </Card>
    </div>
  );
}

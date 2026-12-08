import { useState, type FormEvent } from "react";
import { Badge, Button, Card, ErrorBox, Input, Label, Table, Td } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { fmt, useFetch } from "../../lib/hooks";
import type { Role, User } from "../../lib/types";

const ROLES: Role[] = ["super_admin", "investigator", "analyst", "auditor"];
const toggle = (rs: Role[], r: Role) => (rs.includes(r) ? rs.filter((x) => x !== r) : [...rs, r]);

export default function Settings() {
  const { user, hasRole } = useAuth();
  return (
    <>
      <h1 className="text-xl font-semibold">Settings</h1>
      <Card title="Your account">
        <dl className="grid grid-cols-3 gap-3 text-sm">
          <div><dt className="text-xs text-slate-500">Email</dt><dd>{user?.email}</dd></div>
          <div><dt className="text-xs text-slate-500">Name</dt><dd>{user?.full_name ?? "—"}</dd></div>
          <div><dt className="text-xs text-slate-500">Roles</dt><dd className="flex gap-1">{user?.roles.map((r) => <Badge key={r} value={r} />)}</dd></div>
        </dl>
        <p className="mt-3 text-xs text-slate-500">Signing out revokes every access token issued to this account.</p>
      </Card>
      {hasRole("super_admin") && <Users />}
    </>
  );
}

function Users() {
  const list = useFetch<User[]>("/users");
  const [err, setErr] = useState<string | null>(null);
  const blank = { email: "", full_name: "", password: "", roles: ["investigator"] as Role[] };
  const [f, setF] = useState(blank);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.post("/users", f); setF(blank); setErr(null); list.reload(); } catch (x) { setErr(errorMessage(x)); }
  };
  const patch = async (u: User, body: Partial<User>) => {
    try { await api.patch(`/users/${u.id}`, body); setErr(null); list.reload(); } catch (x) { setErr(errorMessage(x)); }
  };
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card title="Users" className="xl:col-span-2">
        <ErrorBox error={err ?? list.error} />
        <Table head={["User", "Roles (click to toggle)", "Created", "Active"]}>
          {list.data?.map((u) => (
            <tr key={u.id}>
              <Td>{u.full_name || "—"}<div className="text-xs text-slate-500">{u.email}</div></Td>
              <Td>
                <div className="flex flex-wrap gap-1">
                  {ROLES.map((r) => (
                    <button key={r} onClick={() => patch(u, { roles: toggle(u.roles, r) })}
                      className={`rounded px-1.5 py-0.5 text-[11px] ${u.roles.includes(r) ? "bg-cyan-500/20 text-cyan-300" : "bg-slate-800 text-slate-500"}`}>{r}</button>
                  ))}
                </div>
              </Td>
              <Td>{fmt.dt(u.created_at)}</Td>
              <Td><Button variant={u.is_active ? "ghost" : "primary"} onClick={() => patch(u, { is_active: !u.is_active })}>{u.is_active ? "Deactivate" : "Activate"}</Button></Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="Create user">
        <form onSubmit={create} className="space-y-3">
          <Label text="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></Label>
          <Label text="Full name"><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Label>
          <Label text="Initial password (≥ 12 characters)"><Input type="password" autoComplete="new-password" minLength={12} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></Label>
          <div className="flex flex-wrap gap-3 text-xs">
            {ROLES.map((r) => (
              <label key={r} className="flex items-center gap-1">
                <input type="checkbox" checked={f.roles.includes(r)} onChange={() => setF({ ...f, roles: toggle(f.roles, r) })} />{r}
              </label>
            ))}
          </div>
          <Button className="w-full">Create</Button>
        </form>
      </Card>
    </div>
  );
}

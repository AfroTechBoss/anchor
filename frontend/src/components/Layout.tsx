import { NavLink, Outlet } from "react-router-dom";
import { CONSOLE_ROLES, useAuth } from "../lib/auth";
import { useSelectedInvestigation } from "../lib/hooks";
import type { Role } from "../lib/types";
import { Badge, Select } from "./ui";

const NAV: { to: string; label: string; roles?: Role[] }[] = [
  { to: "/", label: "Overview" },
  { to: "/investigations", label: "Investigations", roles: CONSOLE_ROLES },
  { to: "/sessions", label: "Active Sessions", roles: CONSOLE_ROLES },
  { to: "/locations", label: "Location Intelligence", roles: CONSOLE_ROLES },
  { to: "/audio", label: "Audio Evidence", roles: CONSOLE_ROLES },
  { to: "/camera", label: "Camera & Video", roles: CONSOLE_ROLES },
  { to: "/diagnostics", label: "Network Diagnostics", roles: CONSOLE_ROLES },
  { to: "/evidence", label: "Evidence Repository", roles: CONSOLE_ROLES },
  { to: "/audit", label: "Audit Logs" },
  { to: "/settings", label: "Settings" },
];

export default function Layout() {
  const { user, logout, hasRole } = useAuth();
  const canConsole = hasRole(...CONSOLE_ROLES);
  return (
    <div className="flex min-h-screen">
      <aside className="w-60 shrink-0 border-r border-slate-800 bg-slate-950">
        <div className="flex items-center gap-2 px-5 py-5">
          <span className="grid h-8 w-8 place-items-center rounded-md bg-cyan-500/20 font-mono text-cyan-300">⚓</span>
          <div>
            <div className="font-semibold tracking-wide">ANCHOR</div>
            <div className="text-[10px] uppercase tracking-widest text-slate-500">Investigator Console</div>
          </div>
        </div>
        <nav className="space-y-0.5 px-3">
          {NAV.filter((n) => !n.roles || hasRole(...n.roles)).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"}
              className={({ isActive }) => `block rounded-md px-3 py-2 text-sm ${isActive ? "bg-cyan-500/10 text-cyan-300" : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"}`}>
              {n.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-slate-800 bg-slate-950/80 px-6 py-3">
          {canConsole ? <InvestigationPicker /> : <span className="text-sm text-slate-500">Audit access</span>}
          <div className="flex items-center gap-3 text-sm">
            <span className="text-slate-400">{user?.full_name || user?.email}</span>
            {user?.roles.map((r) => <Badge key={r} value={r} />)}
            <button className="text-slate-400 hover:text-rose-300" onClick={logout}>Sign out</button>
          </div>
        </header>
        <main className="flex-1 space-y-4 p-6"><Outlet /></main>
      </div>
    </div>
  );
}

function InvestigationPicker() {
  const { investigations, selected, setSelected } = useSelectedInvestigation();
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs uppercase tracking-wider text-slate-500">Case</span>
      <Select className="w-80" value={selected?.id ?? ""} onChange={(e) => setSelected(e.target.value || null)}>
        {!investigations.length && <option value="">No investigations</option>}
        {investigations.map((i) => <option key={i.id} value={i.id}>{i.reference} — {i.title}</option>)}
      </Select>
      {selected && <Badge value={selected.status} />}
    </div>
  );
}

/** Wrapper for pages that need a selected investigation. */
export function NeedsCase({ children }: { children: (id: string) => React.ReactNode }) {
  const { selected } = useSelectedInvestigation();
  if (!selected) return <p className="text-slate-500">Select or create an investigation first.</p>;
  return <>{children(selected.id)}</>;
}

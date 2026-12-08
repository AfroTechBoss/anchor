import { NavLink, Outlet } from "react-router-dom";
import { CONSOLE_ROLES, useAuth } from "../lib/auth";
import { useLiveInvestigation, useSelectedInvestigation } from "../lib/hooks";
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
  const items = NAV.filter((n) => !n.roles || hasRole(...n.roles));
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-950/95">
        <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-5">
          <span className="grid h-9 w-9 place-items-center rounded border border-cyan-400/40 bg-cyan-400/10 text-cyan-300">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="5" r="2.2" /><path d="M12 7.2V21M5 12H3a9 9 0 0 0 18 0h-2M8 10h8" /></svg>
          </span>
          <div>
            <div className="text-[15px] font-semibold tracking-[0.2em] text-slate-50">ANCHOR</div>
            <div className="font-mono text-[9px] uppercase tracking-[0.2em] text-slate-500">Investigator console</div>
          </div>
        </div>
        <nav className="flex-1 space-y-px overflow-y-auto px-3 py-4">
          {items.map((n, i) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"}
              className={({ isActive }) => `group flex items-center gap-3 rounded px-3 py-2 text-sm transition-colors ${isActive ? "bg-slate-800/70 text-slate-50" : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"}`}>
              {({ isActive }) => (<>
                <span className={`font-mono text-[10px] tabular-nums ${isActive ? "text-cyan-400" : "text-slate-600 group-hover:text-slate-500"}`}>{String(i + 1).padStart(2, "0")}</span>
                <span className="flex-1">{n.label}</span>
                {isActive && <span className="h-1.5 w-1.5 bg-cyan-400" />}
              </>)}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-800 px-5 py-4">
          <div className="truncate text-sm text-slate-200">{user?.full_name || user?.email}</div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">{user?.roles.map((r) => <Badge key={r} value={r} />)}</div>
          <button className="mt-3 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500 transition-colors hover:text-rose-300" onClick={logout}>Sign out &rarr;</button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-[500] flex items-center justify-between gap-4 border-b border-slate-800 bg-slate-950/85 px-8 py-3 backdrop-blur">
          {canConsole ? <InvestigationPicker /> : <span className="font-mono text-xs uppercase tracking-[0.14em] text-slate-500">Audit access</span>}
          <LiveIndicator enabled={canConsole} />
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-6 px-8 py-8"><Outlet /></main>
      </div>
    </div>
  );
}

/** Holds the selected case's live channel open on every page so data refreshes without reloading. */
function LiveIndicator({ enabled }: { enabled: boolean }) {
  const { selected } = useSelectedInvestigation();
  const connected = useLiveInvestigation(enabled ? selected?.id ?? null : null);
  const on = enabled && !!selected && connected;
  return (
    <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500" title={on ? "Receiving live updates" : "Live updates paused — data refreshes on focus"}>
      <span className={`h-1.5 w-1.5 rounded-full ${on ? "pulse-dot bg-cyan-400" : "bg-slate-600"}`} />
      {on ? "Live · session audited" : "Session audited"}
    </div>
  );
}

function InvestigationPicker() {
  const { investigations, selected, setSelected } = useSelectedInvestigation();
  return (
    <div className="flex items-center gap-3">
      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500">Case</span>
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
  if (!selected) return <p className="rounded-md border border-dashed border-slate-700 px-6 py-12 text-center text-sm text-slate-500">Select or create an investigation to continue.</p>;
  return <>{children(selected.id)}</>;
}

import { NavLink, Outlet } from "react-router-dom";
import { CONSOLE_ROLES, useAuth } from "../lib/auth";
import { useLiveInvestigation, useSelectedInvestigation } from "../lib/hooks";
import type { Role } from "../lib/types";
import { Icon, type IconName } from "./icons";
import { Badge } from "./ui";

const NAV: { to: string; label: string; icon: IconName; roles?: Role[] }[] = [
  { to: "/", label: "Overview", icon: "grid" },
  { to: "/investigations", label: "Investigations", icon: "folder", roles: CONSOLE_ROLES },
  { to: "/sessions", label: "Active Sessions", icon: "radio", roles: CONSOLE_ROLES },
  { to: "/locations", label: "Location Intelligence", icon: "pin", roles: CONSOLE_ROLES },
  { to: "/audio", label: "Audio Evidence", icon: "mic", roles: CONSOLE_ROLES },
  { to: "/camera", label: "Camera & Video", icon: "video", roles: CONSOLE_ROLES },
  { to: "/diagnostics", label: "Network Diagnostics", icon: "pulse", roles: CONSOLE_ROLES },
  { to: "/evidence", label: "Evidence Repository", icon: "shield", roles: CONSOLE_ROLES },
  { to: "/audit", label: "Audit Logs", icon: "scroll" },
  { to: "/settings", label: "Settings", icon: "gear" },
];

export default function Layout() {
  const { user, logout, hasRole } = useAuth();
  const canConsole = hasRole(...CONSOLE_ROLES);
  const items = NAV.filter((n) => !n.roles || hasRole(...n.roles));
  const name = user?.full_name || user?.email || "";
  const initials = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 z-[600] flex h-screen w-[76px] shrink-0 flex-col items-center gap-2 py-5">
        <div className="mb-4 grid h-11 w-11 place-items-center text-[13px] font-semibold tracking-[0.2em] text-cyan-300" title="Anchor">AN</div>
        <nav className="flex flex-1 flex-col items-center gap-1.5 overflow-y-auto">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} aria-label={n.label}
              className={({ isActive }) => `group relative grid h-11 w-11 place-items-center rounded-xl border transition-all ${isActive ? "border-cyan-400/30 bg-cyan-400/15 text-cyan-300 shadow-[0_0_20px_-4px_rgb(43_220_200/0.45)]" : "border-white/[0.05] bg-white/[0.025] text-slate-400 hover:border-white/10 hover:text-slate-100"}`}>
              <Icon name={n.icon} />
              <span className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-md border border-white/10 bg-slate-900 px-2 py-1 text-xs text-slate-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100">{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <button onClick={logout} aria-label="Sign out" title="Sign out" className="grid h-11 w-11 place-items-center rounded-xl border border-white/[0.05] bg-white/[0.025] text-slate-400 transition-colors hover:border-rose-500/30 hover:text-rose-300">
          <Icon name="logout" />
        </button>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-[500] flex items-center justify-between gap-4 bg-slate-950/70 px-6 py-4 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-3">
            <span className="mr-2 hidden text-[15px] font-semibold tracking-[0.28em] text-slate-50 md:inline">ANCHOR</span>
            {canConsole ? <InvestigationPicker /> : <span className="glass rounded-xl px-3 py-2 text-sm text-slate-400">Audit access</span>}
          </div>
          <div className="flex items-center gap-3">
            <LiveIndicator enabled={canConsole} />
            <div className="glass flex items-center gap-3 rounded-xl py-1.5 pl-1.5 pr-3">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-cyan-400/30 to-cyan-700/30 text-xs font-semibold text-cyan-100">{initials}</span>
              <div className="hidden leading-tight lg:block">
                <div className="max-w-[160px] truncate text-sm text-slate-100">{name}</div>
                <div className="text-[11px] capitalize text-slate-500">{user?.roles.map((r) => r.replace(/_/g, " ")).join(" · ")}</div>
              </div>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1500px] flex-1 space-y-5 px-6 pb-10 pt-2"><Outlet /></main>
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
    <div className="glass flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs text-slate-400" title={on ? "Receiving live updates" : "Live updates paused — data refreshes on focus"}>
      <span className={`h-1.5 w-1.5 rounded-full ${on ? "pulse-dot bg-cyan-400 shadow-[0_0_8px_rgb(43_220_200)]" : "bg-slate-600"}`} />
      {on ? "Live · session audited" : "Session audited"}
    </div>
  );
}

function InvestigationPicker() {
  const { investigations, selected, setSelected } = useSelectedInvestigation();
  return (
    <div className="flex min-w-0 items-center gap-2">
      <label className="glass relative flex min-w-0 items-center gap-2 rounded-xl py-2 pl-3 pr-8 text-sm">
        <span className="text-slate-500">Case:</span>
        <select className="min-w-0 max-w-[340px] cursor-pointer appearance-none truncate bg-transparent text-slate-100 focus:outline-none [&>option]:bg-slate-900" value={selected?.id ?? ""} onChange={(e) => setSelected(e.target.value || null)}>
        {!investigations.length && <option value="">No investigations</option>}
        {investigations.map((i) => <option key={i.id} value={i.id}>{i.reference} — {i.title}</option>)}
        </select>
        <Icon name="chevron" size={14} className="pointer-events-none absolute right-3 text-slate-500" />
      </label>
      {selected && <Badge value={selected.status} />}
    </div>
  );
}

/** Wrapper for pages that need a selected investigation. */
export function NeedsCase({ children }: { children: (id: string) => React.ReactNode }) {
  const { selected } = useSelectedInvestigation();
  if (!selected) return <p className="rounded-2xl border border-dashed border-white/10 px-6 py-12 text-center text-sm text-slate-500">Select or create an investigation to continue.</p>;
  return <>{children(selected.id)}</>;
}

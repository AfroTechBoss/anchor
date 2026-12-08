import { useMemo } from "react";
import { Area, AreaChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Circle, CircleMarker, MapContainer, TileLayer } from "react-leaflet";
import { Icon } from "../../components/icons";
import { Card, Empty, ErrorBox, Stat, Table, Td } from "../../components/ui";
import { fmt, useFetch, useSelectedInvestigation } from "../../lib/hooks";
import type { LocationObs, Overview as O } from "../../lib/types";
import { FitBounds } from "./Locations";

const tip = {
  cursor: { fill: "rgba(43,220,200,0.06)" },
  contentStyle: { background: "#0c171a", border: "1px solid #26373a", borderRadius: 10, fontSize: 12 },
  itemStyle: { color: "#cbd9da" },
  labelStyle: { color: "#84999c" },
};

export default function Overview() {
  const { data, error } = useFetch<O>("/overview", undefined, { live: true, poll: 15_000 });
  const events = data?.recent_activity ?? [];
  const byType = Object.entries(
    events.reduce<Record<string, number>>((a, e) => { const k = e.event_type.split(".")[0]; a[k] = (a[k] ?? 0) + 1; return a; }, {}),
  ).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  const timeline = useMemo(() => {
    const b = new Map<string, number>();
    [...events].reverse().forEach((e) => {
      const d = new Date(e.created_at); d.setMinutes(0, 0, 0);
      const k = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      b.set(k, (b.get(k) ?? 0) + 1);
    });
    return [...b].map(([t, n]) => ({ t, n }));
  }, [events]);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div>
          <h1>Operations Center</h1>
          <p className="mt-1.5 text-sm text-slate-400">Consent-based field sessions, evidence integrity and audit activity in real time.</p>
        </div>
      </div>
      <ErrorBox error={error} />

      <div className="grid gap-5 xl:grid-cols-12">
        <FieldMap />
        <div className="grid gap-5 xl:col-span-4">
          <IntegrityGauge records={data?.evidence_records} failures={data?.integrity_failures} />
          <Card title="Activity by category">
            <div className="h-44">
              {byType.length ? (
                <ResponsiveContainer>
                  <BarChart data={byType} layout="vertical" margin={{ left: 0, right: 8 }}>
                    <XAxis type="number" hide allowDecimals={false} />
                    <YAxis type="category" dataKey="name" stroke="#5e7376" tickLine={false} axisLine={false} fontSize={11} width={84} />
                    <Tooltip {...tip} />
                    <Bar dataKey="count" fill="#2bdcc8" radius={[0, 6, 6, 0]} barSize={10} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <Empty>No activity yet</Empty>}
            </div>
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
        <Stat label="Investigations" icon={<Icon name="folder" size={16} />} value={data?.total_investigations ?? "—"} />
        <Stat label="Active cases" icon={<Icon name="radio" size={16} />} value={data?.active_investigations ?? "—"} />
        <Stat label="Live sessions" icon={<Icon name="pulse" size={16} />} value={data?.active_sessions ?? "—"} hint={data?.active_sessions ? "live" : undefined} />
        <Stat label="Evidence records" icon={<Icon name="db" size={16} />} value={data?.evidence_records ?? "—"} />
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        <Card title="Activity timeline" className="xl:col-span-5" actions={<span className="text-xs text-slate-500">latest {events.length} events · by hour</span>}>
          <div className="h-64">
            {timeline.length ? (
              <ResponsiveContainer>
                <AreaChart data={timeline} margin={{ left: -24, right: 4, top: 8 }}>
                  <defs>
                    <linearGradient id="tl" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#2bdcc8" stopOpacity={0.45} />
                      <stop offset="100%" stopColor="#2bdcc8" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="t" stroke="#5e7376" fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis stroke="#5e7376" fontSize={10} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip {...tip} cursor={{ stroke: "#26373a" }} />
                  <Area type="monotone" dataKey="n" name="events" stroke="#2bdcc8" strokeWidth={1.75} fill="url(#tl)" />
                </AreaChart>
              </ResponsiveContainer>
            ) : <Empty>No activity yet</Empty>}
          </div>
        </Card>
        <Card title="Recent activity" className="xl:col-span-7">
          <div className="max-h-64 overflow-y-auto">
            <Table head={["Time", "Event", "Actor"]}>
              {events.slice(0, 20).map((e) => (
                <tr key={e.id}><Td>{fmt.dt(e.created_at)}</Td><Td mono><span className="text-cyan-300/90">{e.event_type}</span></Td><Td>{e.actor_label ?? e.actor_type}</Td></tr>
              ))}
            </Table>
          </div>
        </Card>
      </div>
    </>
  );
}

/** Hero map of the selected case's browser-reported positions. Accuracy is drawn, never hidden. */
function FieldMap() {
  const { selected } = useSelectedInvestigation();
  const locs = useFetch<LocationObs[]>(selected ? `/investigations/${selected.id}/locations` : null, undefined, { live: ["location."] });
  const pts = useMemo(() => [...(locs.data ?? [])].sort((a, b) => a.captured_at.localeCompare(b.captured_at)), [locs.data]);
  const latest = pts[pts.length - 1];
  return (
    <section className="glass relative overflow-hidden rounded-2xl xl:col-span-8">
      <div className="h-[460px]">
        <MapContainer center={[20, 10]} zoom={2} minZoom={2} zoomControl={false} attributionControl scrollWheelZoom={false} className="h-full w-full !rounded-none">
          <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <FitBounds pts={pts} />
          {pts.map((p) => (
            <Circle key={`c${p.id}`} center={[p.latitude, p.longitude]} radius={p.accuracy}
              pathOptions={{ color: "#2bdcc8", weight: 1, opacity: p === latest ? 0.7 : 0.25, fillOpacity: p === latest ? 0.12 : 0.04 }} />
          ))}
          {pts.map((p) => (
            <CircleMarker key={p.id} center={[p.latitude, p.longitude]} radius={p === latest ? 6 : 3}
              pathOptions={{ color: "#57f2dc", weight: p === latest ? 2 : 1, fillColor: "#2bdcc8", fillOpacity: 1, className: p === latest ? "ping-ring" : undefined }} />
          ))}
        </MapContainer>
      </div>
      <div className="pointer-events-none absolute inset-0 z-[400] bg-[radial-gradient(ellipse_at_center,transparent_45%,rgb(5_12_14/0.85))]" />
      <div className="pointer-events-none absolute left-6 top-5 z-[401]">
        <h2 className="text-xl font-medium tracking-tight text-slate-50">Field map</h2>
        <p className="mt-1 text-sm text-slate-400">{selected ? `${selected.reference} — ${selected.title}` : "Select a case to plot its sessions"}</p>
      </div>
      <div className="pointer-events-none absolute bottom-4 left-6 right-6 z-[401] flex flex-wrap items-end justify-between gap-3 text-xs">
        <div className="glass rounded-xl px-3 py-2 text-slate-300">
          {latest ? <>Latest fix {fmt.dt(latest.captured_at)} · <span className="text-cyan-300">±{Math.round(latest.accuracy)} m</span> reported accuracy</> : "No positions recorded"}
        </div>
        <div className="glass rounded-xl px-3 py-2 text-slate-400"><span className="text-slate-100 tabular-nums">{pts.length}</span> observations · circles show browser-reported accuracy</div>
      </div>
    </section>
  );
}

/** Share of evidence records with no recorded integrity failure. */
function IntegrityGauge({ records, failures }: { records?: number; failures?: number }) {
  const known = records !== undefined && failures !== undefined;
  const pct = !known ? 0 : records ? Math.max(0, (records - failures) / records) : 1;
  const bad = !!failures;
  const R = 80, C = Math.PI * R;
  const ticks = Array.from({ length: 41 }, (_, i) => Math.PI * (1 - i / 40));
  return (
    <Card title="Evidence integrity" className={bad ? "!border-rose-500/40" : undefined}
      actions={<span className={`rounded-full px-2 py-0.5 text-[11px] ${bad ? "bg-rose-500/10 text-rose-300" : "bg-cyan-400/10 text-cyan-300"}`}>{bad ? `${failures} failure${failures === 1 ? "" : "s"}` : "SHA-256 intact"}</span>}>
      <div className="relative mx-auto -mb-2 w-full max-w-[260px]">
        <svg viewBox="0 0 200 116" className="w-full">
          {ticks.map((a, i) => {
            const on = i / 40 <= pct;
            return <line key={i} x1={100 + 92 * Math.cos(a)} y1={104 - 92 * Math.sin(a)} x2={100 + (i % 5 ? 96 : 99) * Math.cos(a)} y2={104 - (i % 5 ? 96 : 99) * Math.sin(a)}
              stroke={on ? (bad ? "#fb7185" : "#2bdcc8") : "#26373a"} strokeWidth={1.2} />;
          })}
          <path d={`M ${100 - R} 104 A ${R} ${R} 0 0 1 ${100 + R} 104`} fill="none" stroke="#17262a" strokeWidth={6} strokeLinecap="round" />
          <path d={`M ${100 - R} 104 A ${R} ${R} 0 0 1 ${100 + R} 104`} fill="none" stroke={bad ? "#fb7185" : "#2bdcc8"} strokeWidth={6} strokeLinecap="round"
            strokeDasharray={C} strokeDashoffset={C * (1 - pct)} style={{ transition: "stroke-dashoffset .8s ease", filter: `drop-shadow(0 0 6px ${bad ? "#fb7185" : "#2bdcc8"})` }} />
        </svg>
        <div className="absolute inset-x-0 bottom-3 text-center">
          <div className={`text-[40px] font-light leading-none tabular-nums tracking-tight ${bad ? "text-rose-300" : "text-slate-50"}`}>{known ? `${(pct * 100).toFixed(pct === 1 ? 0 : 1)}%` : "—"}</div>
          <div className="mt-1 text-xs text-slate-400">{known ? `${records! - failures!} of ${records} records clean` : "Loading"}</div>
        </div>
      </div>
    </Card>
  );
}

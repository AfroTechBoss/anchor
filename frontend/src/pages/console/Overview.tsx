import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, ErrorBox, Stat, Table, Td } from "../../components/ui";
import { fmt, useFetch } from "../../lib/hooks";
import type { Overview as O } from "../../lib/types";

export default function Overview() {
  const { data, error } = useFetch<O>("/overview", undefined, { live: true, poll: 15_000 });
  const byType = Object.entries(
    (data?.recent_activity ?? []).reduce<Record<string, number>>((a, e) => {
      const k = e.event_type.split(".")[0]; a[k] = (a[k] ?? 0) + 1; return a;
    }, {}),
  ).map(([name, count]) => ({ name, count }));
  return (
    <>
      <h1 className="text-xl font-semibold">Overview</h1>
      <ErrorBox error={error} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Investigations" value={data?.total_investigations ?? "—"} />
        <Stat label="Active cases" value={data?.active_investigations ?? "—"} />
        <Stat label="Live sessions" value={data?.active_sessions ?? "—"} />
        <Stat label="Evidence records" value={data?.evidence_records ?? "—"} />
        <Stat label="Integrity failures" value={data?.integrity_failures ?? "—"} alert={!!data?.integrity_failures} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Activity by category">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={byType} layout="vertical" margin={{ left: 20 }}>
                <XAxis type="number" stroke="#8b8f97" fontSize={11} allowDecimals={false} />
                <YAxis type="category" dataKey="name" stroke="#8b8f97" fontSize={11} width={90} />
                <Tooltip cursor={{ fill: "rgba(18,20,24,0.04)", stroke: "#d3d2cd" }} contentStyle={{ background: "#fffefb", border: "1px solid #d3d2cd", borderRadius: 4, fontSize: 12 }} itemStyle={{ color: "#30343b" }} labelStyle={{ color: "#686d77" }} />
                <Bar dataKey="count" fill="#2843d0" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Recent activity" className="lg:col-span-2">
          <Table head={["Time", "Event", "Actor"]}>
            {data?.recent_activity.slice(0, 15).map((e) => (
              <tr key={e.id}><Td>{fmt.dt(e.created_at)}</Td><Td mono>{e.event_type}</Td><Td>{e.actor_label ?? e.actor_type}</Td></tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}

import { useEffect, useMemo, useState } from "react";
import { Circle, CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import { NeedsCase } from "../../components/Layout";
import { Card, Empty, ErrorBox, Select, Table, Td } from "../../components/ui";
import { fmt, useFetch } from "../../lib/hooks";
import type { LocationObs, Session } from "../../lib/types";

export default function Locations() {
  return <><h1 className="text-xl font-semibold">Location Intelligence</h1><NeedsCase>{(id) => <LocationsFor invId={id} />}</NeedsCase></>;
}

function FitBounds({ pts }: { pts: LocationObs[] }) {
  const map = useMap();
  const key = pts.length ? `${pts[0].id}:${pts.length}` : "";
  useEffect(() => {
    if (!pts.length) return;
    const lats = pts.map((p) => p.latitude), lngs = pts.map((p) => p.longitude);
    map.fitBounds([[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]], { padding: [40, 40], maxZoom: 17 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

function LocationsFor({ invId }: { invId: string }) {
  const [sessionId, setSessionId] = useState("");
  const sessions = useFetch<Session[]>(`/investigations/${invId}/sessions`, undefined, { live: ["session.", "consent."] });
  const locs = useFetch<LocationObs[]>(`/investigations/${invId}/locations`, sessionId ? { session_id: sessionId } : undefined, { live: ["location."] });
  const pts = useMemo(() => [...(locs.data ?? [])].sort((a, b) => a.captured_at.localeCompare(b.captured_at)), [locs.data]);
  const latest = pts[pts.length - 1];
  const refOf = (sid: string) => sessions.data?.find((s) => s.id === sid)?.participant_reference ?? sid.slice(0, 8);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Select className="max-w-xs" value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
          <option value="">All sessions</option>
          {sessions.data?.map((s) => <option key={s.id} value={s.id}>{s.participant_reference}</option>)}
        </Select>
        <span className="text-xs text-slate-500">Positions are browser-reported. Circles show the reported accuracy radius; the true position may be anywhere inside it.</span>
      </div>
      <ErrorBox error={locs.error} />
      <Card>
        <div className="h-[480px]">
          <MapContainer center={[20, 0]} zoom={2} className="h-full w-full">
            <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <FitBounds pts={pts} />
            {sessionId && pts.length > 1 && <Polyline positions={pts.map((p) => [p.latitude, p.longitude] as [number, number])} pathOptions={{ color: "#2843d0", weight: 1.5, opacity: 0.6 }} />}
            {pts.map((p) => (
              <Circle key={`c${p.id}`} center={[p.latitude, p.longitude]} radius={p.accuracy}
                pathOptions={{ color: p === latest ? "#2843d0" : "#8b8f97", weight: 1, fillOpacity: p === latest ? 0.15 : 0.05 }} />
            ))}
            {pts.map((p) => (
              <CircleMarker key={p.id} center={[p.latitude, p.longitude]} radius={p === latest ? 6 : 3}
                pathOptions={{ color: p === latest ? "#2843d0" : "#686d77", fillOpacity: 1 }}>
                <Popup>
                  <div className="text-xs">
                    <b>{refOf(p.session_id)}</b><br />
                    {p.latitude.toFixed(6)}, {p.longitude.toFixed(6)}<br />
                    ±{Math.round(p.accuracy)} m (browser-reported accuracy)<br />
                    captured {fmt.dt(p.captured_at)}
                  </div>
                </Popup>
              </CircleMarker>
            ))}
          </MapContainer>
        </div>
      </Card>
      <Card title={`Observations (${pts.length})`}>
        {!pts.length ? <Empty>No location observations.</Empty> : (
          <Table head={["Participant", "Latitude", "Longitude", "Accuracy", "Altitude", "Captured", "Received"]}>
            {[...pts].reverse().slice(0, 200).map((p) => (
              <tr key={p.id}>
                <Td>{refOf(p.session_id)}</Td><Td mono>{p.latitude.toFixed(6)}</Td><Td mono>{p.longitude.toFixed(6)}</Td>
                <Td mono>±{Math.round(p.accuracy)} m</Td><Td mono>{p.altitude != null ? `${p.altitude.toFixed(0)} m` : "—"}</Td>
                <Td>{fmt.dt(p.captured_at)}</Td><Td>{fmt.dt(p.received_at)}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}

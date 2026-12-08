import { useState } from "react";
import EvidenceTable, { EvidenceFilter } from "../../components/EvidenceTable";
import { NeedsCase } from "../../components/Layout";
import { Button, Card, ErrorBox, Select } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";
import { useAuth, WRITE_ROLES } from "../../lib/auth";
import { useFetch, useLiveInvestigation } from "../../lib/hooks";
import type { Evidence } from "../../lib/types";

function EvidenceView({ invId, types, title, upload }: { invId: string; types: Evidence["evidence_type"][]; title: string; upload?: boolean }) {
  const list = useFetch<Evidence[]>(`/investigations/${invId}/evidence`, types.length === 1 ? { evidence_type: types[0] } : undefined);
  useLiveInvestigation(invId, (t) => { if (t.startsWith("evidence.")) list.reload(); });
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const items = (list.data ?? []).filter((e) =>
    (types.length === 0 || types.includes(e.evidence_type)) &&
    (!status || e.status === status) &&
    (!q || e.original_filename.toLowerCase().includes(q.toLowerCase()) || e.sha256_hash.startsWith(q.toLowerCase())));
  return (
    <Card title={title} actions={<>
      <EvidenceFilter value={q} onChange={setQ} />
      <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36">
        <option value="">Any status</option><option value="registered">registered</option><option value="archived">archived</option>
      </Select>
    </>}>
      <ErrorBox error={list.error} />
      {upload && <ManualUpload invId={invId} onDone={list.reload} />}
      <EvidenceTable items={items} onChange={list.reload} preview />
    </Card>
  );
}

function ManualUpload({ invId, onDone }: { invId: string; onDone: () => void }) {
  const { hasRole } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState("document");
  const [err, setErr] = useState<string | null>(null);
  if (!hasRole(...WRITE_ROLES)) return null;
  const send = async () => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file); fd.append("evidence_type", type); fd.append("investigation_id", invId);
    fd.append("acquired_at", new Date(file.lastModified || Date.now()).toISOString());
    fd.append("client_upload_id", crypto.randomUUID());
    try { await api.post("/evidence", fd); setFile(null); setErr(null); onDone(); } catch (x) { setErr(errorMessage(x)); }
  };
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-dashed border-slate-700 p-3 text-sm">
      <span className="text-slate-400">Register investigator-acquired evidence:</span>
      <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" />
      <Select value={type} onChange={(e) => setType(e.target.value)} className="w-32">
        {["document", "image", "audio", "video"].map((t) => <option key={t}>{t}</option>)}
      </Select>
      <Button disabled={!file} onClick={send}>Upload & hash</Button>
      <ErrorBox error={err} />
    </div>
  );
}

export const AudioEvidence = () => (
  <><h1 className="text-xl font-semibold">Audio Evidence</h1>
    <NeedsCase>{(id) => <EvidenceView invId={id} types={["audio"]} title="Audio recordings" />}</NeedsCase></>
);

export const CameraEvidence = () => (
  <>
    <h1 className="text-xl font-semibold">Camera & Video</h1>
    <p className="text-xs text-slate-500">Captured only while the participant had the portal open, with the browser's camera indicator visible. Simultaneous front and rear capture depends on the device and is not guaranteed.</p>
    <NeedsCase>{(id) => <EvidenceView invId={id} types={["image", "video"]} title="Photos and video" />}</NeedsCase>
  </>
);

export const EvidenceRepository = () => (
  <><h1 className="text-xl font-semibold">Evidence Repository</h1>
    <NeedsCase>{(id) => <EvidenceView invId={id} types={[]} title="All evidence" upload />}</NeedsCase></>
);

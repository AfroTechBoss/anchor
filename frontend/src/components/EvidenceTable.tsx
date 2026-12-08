import { useEffect, useState } from "react";
import { api, downloadEvidence, errorMessage, evidenceObjectUrl } from "../lib/api";
import { useAuth, WRITE_ROLES } from "../lib/auth";
import { fmt } from "../lib/hooks";
import type { CustodyEvent, Evidence, VerifyResult } from "../lib/types";
import { Badge, Button, Empty, ErrorBox, Input, Modal, Table, Td } from "./ui";

export default function EvidenceTable({ items, onChange, preview }: { items: Evidence[]; onChange: () => void; preview?: boolean }) {
  const { hasRole } = useAuth();
  const [err, setErr] = useState<string | null>(null);
  const [custodyFor, setCustodyFor] = useState<Evidence | null>(null);
  const [viewing, setViewing] = useState<Evidence | null>(null);
  const [lastVerify, setLastVerify] = useState<VerifyResult | null>(null);

  const verify = async (e: Evidence) => {
    try { setLastVerify((await api.post<VerifyResult>(`/evidence/${e.id}/verify`)).data); setErr(null); onChange(); }
    catch (x) { setErr(errorMessage(x)); }
  };
  const download = async (e: Evidence) => {
    try { await downloadEvidence(e.id, e.original_filename); onChange(); } catch (x) { setErr(errorMessage(x)); }
  };
  const archive = async (e: Evidence) => {
    const note = prompt("Archive note (evidence is retained, not deleted):") ?? undefined;
    if (note === undefined) return;
    try { await api.post(`/evidence/${e.id}/archive`, { note }); onChange(); } catch (x) { setErr(errorMessage(x)); }
  };

  return (
    <div className="space-y-3">
      <ErrorBox error={err} />
      {lastVerify && (
        <div className={`rounded-md border px-3 py-2 font-mono text-xs ${lastVerify.integrity_verified ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-rose-500/40 bg-rose-500/10 text-rose-200"}`}>
          {lastVerify.integrity_verified ? "✓ INTEGRITY VERIFIED" : "✗ INTEGRITY FAILURE"} · {lastVerify.algorithm} reference {lastVerify.reference_hash} · computed {lastVerify.computed_hash ?? "file missing"}
        </div>
      )}
      {!items.length ? <Empty>No evidence recorded.</Empty> : (
        <Table head={["Type", "File", "Size", "SHA-256", "Acquired", "Integrity", "Status", ""]}>
          {items.map((e) => (
            <tr key={e.id}>
              <Td><Badge value={e.evidence_type} />{e.camera_facing && <div className="mt-1 text-[11px] text-slate-500">camera: {e.camera_facing}</div>}</Td>
              <Td>{e.original_filename}<div className="text-[11px] text-slate-500">{e.mime_type}{e.duration_seconds ? ` · ${e.duration_seconds.toFixed(1)}s` : ""}</div></Td>
              <Td mono>{fmt.bytes(e.file_size)}</Td>
              <Td mono><span title={e.sha256_hash}>{fmt.hash(e.sha256_hash)}</span></Td>
              <Td>{fmt.dt(e.acquired_at)}</Td>
              <Td>{e.last_verification_ok == null ? <span className="text-slate-500">not checked</span> : <Badge value={e.last_verification_ok ? "verified" : "failed"} />}
                {e.last_verified_at && <div className="text-[11px] text-slate-500">{fmt.dt(e.last_verified_at)}</div>}</Td>
              <Td><Badge value={e.status} /></Td>
              <Td>
                <div className="flex flex-wrap gap-1">
                  {preview && <Button variant="ghost" onClick={() => setViewing(e)}>View</Button>}
                  <Button variant="ghost" onClick={() => verify(e)}>Verify</Button>
                  <Button variant="ghost" onClick={() => download(e)}>Download</Button>
                  <Button variant="ghost" onClick={() => setCustodyFor(e)}>Custody</Button>
                  {hasRole(...WRITE_ROLES) && e.status !== "archived" && <Button variant="ghost" onClick={() => archive(e)}>Archive</Button>}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {custodyFor && <CustodyModal evidence={custodyFor} onClose={() => setCustodyFor(null)} />}
      {viewing && <PreviewModal evidence={viewing} onClose={() => { setViewing(null); onChange(); }} />}
    </div>
  );
}

function CustodyModal({ evidence, onClose }: { evidence: Evidence; onClose: () => void }) {
  const [rows, setRows] = useState<CustodyEvent[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.get<CustodyEvent[]>(`/evidence/${evidence.id}/custody`).then((r) => setRows(r.data)).catch((e) => setErr(errorMessage(e))); }, [evidence.id]);
  return (
    <Modal title={`Chain of custody — ${evidence.original_filename}`} onClose={onClose}>
      <ErrorBox error={err} />
      <p className="mb-3 font-mono text-xs text-slate-500">SHA-256 {evidence.sha256_hash}</p>
      <ol className="relative space-y-3 border-l border-slate-700 pl-5">
        {rows?.map((r) => (
          <li key={r.id}>
            <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full bg-cyan-500" />
            <div className="flex items-center gap-2 text-sm"><Badge value={r.action} /><span className="text-slate-300">{r.actor_label}</span></div>
            <div className="text-xs text-slate-500">{fmt.dt(r.occurred_at)}</div>
            {Object.keys(r.details ?? {}).length > 0 && <pre className="mt-1 overflow-x-auto rounded bg-slate-950 p-2 text-[11px] text-slate-400">{JSON.stringify(r.details, null, 2)}</pre>}
          </li>
        ))}
      </ol>
    </Modal>
  );
}

function PreviewModal({ evidence, onClose }: { evidence: Evidence; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    evidenceObjectUrl(evidence.id).then((x) => { u = x; setUrl(x); }).catch((e) => setErr(errorMessage(e)));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [evidence.id]);
  return (
    <Modal title={evidence.original_filename} onClose={onClose}>
      <ErrorBox error={err} />
      <p className="mb-3 text-xs text-slate-500">Opening evidence is recorded in the chain of custody.</p>
      {url && evidence.evidence_type === "audio" && <audio controls src={url} className="w-full" />}
      {url && evidence.evidence_type === "video" && <video controls src={url} className="max-h-[60vh] w-full rounded" />}
      {url && evidence.evidence_type === "image" && <img src={url} alt={evidence.original_filename} className="max-h-[60vh] rounded" />}
      {url && evidence.evidence_type === "document" && <a className="text-cyan-300 underline" href={url} target="_blank" rel="noreferrer">Open document</a>}
    </Modal>
  );
}

export function EvidenceFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Input placeholder="Filter by filename or hash…" value={value} onChange={(e) => onChange(e.target.value)} className="max-w-xs" />;
}

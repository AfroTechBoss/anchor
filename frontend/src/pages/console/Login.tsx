import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { Button, ErrorBox, Input, Label } from "../../components/ui";
import { errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth";

// Decorative illustration of a custody chain; not real data.
const LEDGER = [
  ["09:41:07", "Consent recorded", "a3f1·9c0e·77b2"],
  ["09:41:52", "Location received", "4be8·d215·0c9a"],
  ["09:43:10", "Evidence registered", "e07c·5a61·b3f4"],
  ["09:43:11", "Integrity verified", "e07c·5a61·b3f4"],
] as const;

export default function Login() {
  const { user, login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await login(email, password); } catch (x) { setErr(errorMessage(x)); } finally { setBusy(false); setPassword(""); }
  };
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.15fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden border-r border-slate-800 px-14 py-12 lg:flex">
        <div className="pointer-events-none absolute -left-48 -top-48 h-[520px] w-[520px] rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:linear-gradient(to_right,rgb(18_20_24/0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgb(18_20_24/0.06)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_30%_40%,black,transparent_75%)]" />

        <div className="relative flex items-baseline gap-3">
          <span className="text-[15px] font-semibold tracking-[0.32em] text-slate-50">ANCHOR</span>
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500">Console</span>
        </div>

        <div className="relative grid gap-12 xl:grid-cols-[1fr_300px] xl:items-end">
          <div className="max-w-lg">
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-cyan-400">Digital intelligence &amp; forensics</p>
            <h1 className="mt-5 font-serif text-[60px] font-medium leading-[1.02] tracking-[-0.02em] text-slate-50">
              Evidence you can <span className="text-cyan-300">stand behind.</span>
            </h1>
            <p className="mt-6 max-w-md text-[15px] leading-relaxed text-slate-400">
              Consent-first capture, SHA-256 integrity on every record, and a chain of custody that cannot be rewritten.
            </p>
          </div>

          <div aria-hidden className="rounded-lg border border-slate-800 bg-slate-900 p-4 shadow-[0_1px_0_rgb(18_20_24/0.04),0_12px_32px_-12px_rgb(18_20_24/0.18)]">
            <div className="mb-3 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.16em]">
              <span className="text-slate-500">Custody chain</span>
              <span className="flex items-center gap-1.5 text-cyan-300"><span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />Intact</span>
            </div>
            <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[3px] before:top-2 before:w-px before:bg-slate-800">
              {LEDGER.map(([t, label, hash], i) => (
                <li key={i} className="relative pl-5">
                  <span className={`absolute left-0 top-1.5 h-[7px] w-[7px] rounded-full border ${i === LEDGER.length - 1 ? "border-cyan-400 bg-cyan-400" : "border-slate-600 bg-slate-950"}`} />
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] text-slate-200">{label}</span>
                    <span className="font-mono text-[10px] text-slate-500">{t}</span>
                  </div>
                  <span className="font-mono text-[10px] tracking-wider text-slate-500">sha256 {hash}…</span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <dl className="relative grid grid-cols-3 gap-6 border-t border-slate-800 pt-6 font-mono text-[10px] uppercase tracking-[0.16em]">
          {[["Consent", "Per capability"], ["Integrity", "SHA-256"], ["Audit", "Append-only"]].map(([k, v]) => (
            <div key={k}><dt className="text-slate-500">{k}</dt><dd className="mt-1.5 text-slate-200">{v}</dd></div>
          ))}
        </dl>
      </section>

      <section className="relative grid place-items-center p-6">
        <div className="w-full max-w-sm">
          <p className="mb-10 text-[15px] font-semibold tracking-[0.32em] text-slate-50 lg:hidden">ANCHOR</p>
          <form onSubmit={submit} className="space-y-5">
            <div className="mb-8">
              <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500">
                <span className="h-px w-6 bg-slate-700" />Restricted system
              </p>
              <h2 className="mt-3 text-[28px] font-semibold tracking-tight text-slate-50">Sign in</h2>
              <p className="mt-2 text-sm text-slate-500">Authorized personnel only. All activity is audited.</p>
            </div>
            <ErrorBox error={err} />
            <Label text="Email"><Input type="email" autoComplete="username" placeholder="name@agency.gov" value={email} onChange={(e) => setEmail(e.target.value)} required /></Label>
            <Label text="Password"><Input type="password" autoComplete="current-password" placeholder="••••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required /></Label>
            <Button className="group w-full py-2.5" disabled={busy}>
              {busy ? "Signing in…" : <span className="inline-flex items-center gap-2">Sign in <span className="transition-transform group-hover:translate-x-0.5">→</span></span>}
            </Button>
          </form>
          <p className="mt-10 border-t border-slate-800 pt-5 text-xs leading-relaxed text-slate-500">
            Participant? Open the secure link your investigator sent you. You don't need an account.
          </p>
        </div>
      </section>
    </div>
  );
}

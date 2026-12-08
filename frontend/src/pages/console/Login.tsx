import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { Button, ErrorBox, Input, Label } from "../../components/ui";
import { errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth";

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
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden border-r border-slate-800 p-12 lg:flex">
        <div className="pointer-events-none absolute -left-40 -top-40 h-[480px] w-[480px] rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded border border-cyan-400/40 bg-cyan-400/10 text-cyan-300">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="5" r="2.2" /><path d="M12 7.2V21M5 12H3a9 9 0 0 0 18 0h-2M8 10h8" /></svg>
          </span>
          <span className="text-[15px] font-semibold tracking-[0.2em] text-slate-50">ANCHOR</span>
        </div>
        <div className="relative max-w-lg">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-cyan-400">Digital intelligence &amp; forensics</p>
          <h1 className="mt-4 text-5xl font-semibold leading-[1.05] tracking-tight text-slate-50">Evidence you can stand behind.</h1>
          <p className="mt-5 text-base leading-relaxed text-slate-400">Consent-first capture, SHA-256 integrity on every record, and a chain of custody that cannot be rewritten.</p>
        </div>
        <dl className="relative grid grid-cols-3 gap-6 border-t border-slate-800 pt-6 font-mono text-[10px] uppercase tracking-[0.16em]">
          {[["Consent", "Per capability"], ["Integrity", "SHA-256"], ["Audit", "Append-only"]].map(([k, v]) => (
            <div key={k}><dt className="text-slate-500">{k}</dt><dd className="mt-1.5 text-slate-200">{v}</dd></div>
          ))}
        </dl>
      </section>
      <section className="grid place-items-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500">Restricted system</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-50">Sign in to the console</h2>
            <p className="mt-2 text-sm text-slate-500">Authorized personnel only. All activity is audited.</p>
          </div>
          <ErrorBox error={err} />
          <Label text="Email"><Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></Label>
          <Label text="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Label>
          <Button className="w-full py-2.5" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
        </form>
      </section>
    </div>
  );
}

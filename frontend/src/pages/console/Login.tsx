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
    <div className="grid min-h-screen place-items-center bg-[radial-gradient(ellipse_at_top,_#0e7490_0%,_transparent_55%)] p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-xl border border-slate-800 bg-slate-900/80 p-6 backdrop-blur">
        <div className="text-center">
          <div className="text-3xl">⚓</div>
          <h1 className="mt-2 text-lg font-semibold tracking-widest">ANCHOR</h1>
          <p className="text-xs text-slate-500">Authorized personnel only. All activity is audited.</p>
        </div>
        <ErrorBox error={err} />
        <Label text="Email"><Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></Label>
        <Label text="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Label>
        <Button className="w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
      </form>
    </div>
  );
}

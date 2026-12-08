import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("glass rounded-2xl p-5", className)}>
      {(title || actions) && (
        <header className="mb-4 flex items-center justify-between gap-2">
          {title && <h2 className="text-[15px] font-medium tracking-tight text-slate-100">{title}</h2>}
          <div className="flex gap-2">{actions}</div>
        </header>
      )}
      {children}
    </section>
  );
}

type Variant = "primary" | "ghost" | "danger";
export function Button({ variant = "primary", className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const v = {
    primary: "bg-cyan-400 text-slate-950 shadow-[0_0_24px_-6px_rgb(43_220_200/0.6)] hover:bg-cyan-300 active:bg-cyan-500",
    ghost: "border border-white/[0.08] bg-white/[0.03] text-slate-200 hover:border-white/15 hover:bg-white/[0.06]",
    danger: "border border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20",
  }[variant];
  return <button {...p} className={cx("rounded-lg px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40", v, className)} />;
}

const field = "w-full rounded-lg border border-white/[0.08] bg-slate-950/60 px-3 py-2 text-sm text-slate-100 placeholder-slate-600 transition-colors hover:border-white/15 focus:border-cyan-400/70 focus:outline-none focus:ring-2 focus:ring-cyan-400/15";
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(field, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(field, p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(field, p.className)} />;

export function Label({ text, children }: { text: string; children: ReactNode }) {
  return <label className="block space-y-1.5"><span className="text-xs font-medium text-slate-400">{text}</span>{children}</label>;
}

const tone: Record<string, string> = {
  active: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  ok: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  verified: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  pending_consent: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  pending_authorization: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  draft: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  suspended: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  completed: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  archived: "bg-slate-600/20 text-slate-400 border-slate-600/30",
  terminated: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  expired: "bg-slate-600/20 text-slate-400 border-slate-600/30",
  failed: "bg-rose-500/15 text-rose-300 border-rose-500/30",
};
export function Badge({ value }: { value: string }) {
  return <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize", tone[value] ?? "border-slate-600 text-slate-300")}>{value.replace(/_/g, " ")}</span>;
}

export function ErrorBox({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div>;
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-sm text-slate-500">{children}</p>;
}

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-white/[0.06] text-xs text-slate-500">
          <tr>{head.map((h, i) => <th key={i} className="px-3 py-2.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-white/[0.04] [&>tr]:transition-colors [&>tr:hover]:bg-cyan-400/[0.04]">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, mono }: { children: ReactNode; mono?: boolean }) => <td className={cx("px-3 py-2.5 align-top text-slate-300", mono && "font-mono text-xs text-slate-400")}>{children}</td>;

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="glass max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl !bg-slate-900 p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold tracking-tight text-slate-50">{title}</h3>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Stat({ label, value, alert, hint, icon }: { label: string; value: ReactNode; alert?: boolean; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className={cx("glass relative overflow-hidden rounded-2xl p-5", alert && "!border-rose-500/40")}>
      {alert && <span className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-rose-500/15 blur-2xl" />}
      <div className="flex items-center justify-between text-sm text-slate-400">{label}{icon && <span className="text-slate-500">{icon}</span>}</div>
      <div className="mt-6 flex items-end justify-between gap-2">
        <span className={cx("text-[34px] font-light leading-none tabular-nums tracking-tight", alert ? "text-rose-300" : "text-slate-50")}>{value}</span>
        {hint && <span className={cx("rounded-md px-1.5 py-0.5 text-[11px]", alert ? "bg-rose-500/10 text-rose-300" : "bg-cyan-400/10 text-cyan-300")}>{hint}</span>}
      </div>
    </div>
  );
}

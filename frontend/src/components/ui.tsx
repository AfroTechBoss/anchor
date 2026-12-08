import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-xl border border-slate-800 bg-slate-900/60 p-4 shadow-lg shadow-black/20", className)}>
      {(title || actions) && (
        <header className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">{title}</h2>}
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
    primary: "bg-cyan-500/90 text-slate-950 hover:bg-cyan-400",
    ghost: "border border-slate-700 text-slate-200 hover:bg-slate-800",
    danger: "bg-rose-600/90 text-white hover:bg-rose-500",
  }[variant];
  return <button {...p} className={cx("rounded-md px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40", v, className)} />;
}

const field = "w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none";
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(field, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(field, p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(field, p.className)} />;

export function Label({ text, children }: { text: string; children: ReactNode }) {
  return <label className="block space-y-1 text-xs text-slate-400"><span>{text}</span>{children}</label>;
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
  return <span className={cx("inline-block rounded border px-2 py-0.5 font-mono text-[11px] uppercase", tone[value] ?? "border-slate-600 text-slate-300")}>{value.replace(/_/g, " ")}</span>;
}

export function ErrorBox({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return <div role="alert" className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div>;
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-slate-500">{children}</p>;
}

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-800 text-xs uppercase text-slate-500">
          <tr>{head.map((h, i) => <th key={i} className="px-2 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-800/70">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, mono }: { children: ReactNode; mono?: boolean }) => <td className={cx("px-2 py-2 align-top", mono && "font-mono text-xs")}>{children}</td>;

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-semibold">{title}</h3>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Stat({ label, value, alert }: { label: string; value: ReactNode; alert?: boolean }) {
  return (
    <div className={cx("rounded-xl border bg-slate-900/60 p-4", alert ? "border-rose-500/50" : "border-slate-800")}>
      <div className="text-xs uppercase tracking-wider text-slate-500">{label}</div>
      <div className={cx("mt-1 font-mono text-3xl", alert ? "text-rose-300" : "text-cyan-300")}>{value}</div>
    </div>
  );
}

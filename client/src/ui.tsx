import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowDown, ArrowDownRight, ArrowLeft, ArrowUp, ArrowUpDown, ArrowUpRight, CheckCircle2, Info, LoaderCircle, Search, X, XCircle, type LucideIcon } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { ZodType } from "zod";
import { daysBetween, formatBs, kathmanduDate, kathmanduTime } from "@shared/dates.ts";
import { formatRs } from "@shared/money.ts";
import { can, type Permission } from "@shared/permissions.ts";
import { ApiError, type Me } from "./api.ts";
import { ERRORS } from "./errors.ts";
import { useT } from "./i18n.ts";

export const MeContext = createContext<Me | null>(null);
export function useMe() { const me = useContext(MeContext)!; return { ...me, can: (p: Permission) => can(me.user.role, p) }; }

// --- Buttons and links ---
type Variant = "primary" | "secondary" | "danger" | "quiet";
const LOOK: Record<Variant, string> = {
  primary: "bg-primary text-white hover:bg-primary-dark disabled:bg-line disabled:text-muted", secondary: "bg-primary-soft text-primary-dark border border-primary hover:bg-primary hover:text-white disabled:bg-white disabled:text-muted disabled:border-line",
  danger: "bg-error text-white hover:brightness-90 disabled:bg-line disabled:text-muted", quiet: "bg-white text-primary border border-line-strong hover:border-primary hover:bg-primary-soft disabled:text-muted",
};
const btn = (v: Variant, extra = "") => `btn inline-flex min-h-10 items-center justify-center gap-2 rounded-control px-4 text-[15px] font-semibold ${LOOK[v]} ${extra}`;
export function Button({ variant = "secondary", busy, className, children, ...p }: ComponentProps<"button"> & { variant?: Variant; busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} className={btn(variant, className)}>{busy && <LoaderCircle size={18} className="animate-spin" aria-hidden />}{children}</button>;
}
export const LinkButton = ({ variant = "secondary", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant }) => <Link {...p} className={btn(variant, className as string)} />;
export const TextLink = (p: ComponentProps<typeof Link>) => <Link {...p} className="font-semibold text-primary underline-offset-2 hover:underline" />;
export const DownloadLink = (p: ComponentProps<"a">) => <a download {...p} className={btn("secondary")} />;

// --- Text and values ---
export const Money = ({ paisa }: { paisa: number }) => <span className="tabular-nums whitespace-nowrap">{formatRs(paisa)}</span>;
/** Bikram Sambat first, with the AD date under it. */
export function DateText({ date, inline }: { date: string; inline?: boolean }) {
  const t = useT();
  return <span className="whitespace-nowrap">{formatBs(date, t.lang)}{inline ? " " : <br />}<span className="text-[13px] text-muted">{inline ? `(${date})` : date}</span></span>;
}
export function TimeText({ at }: { at: string }) {
  const t = useT(), d = kathmanduDate(at);
  return <time dateTime={at} className="whitespace-nowrap">{formatBs(d, t.lang)}, {kathmanduTime(at)}<br /><span className="text-[13px] text-muted">{d}</span></time>;
}
export function useUnits() {
  const t = useT();
  return (units: number, perPack: number) => {
    const sign = units < 0 ? "-" : "", n = Math.abs(units), packs = Math.floor(n / perPack), loose = n % perPack;
    if (perPack === 1) return `${sign}${n}`;
    return sign + ([packs === 1 ? t("1 pack") : packs ? t("{n} packs", { n: packs }) : "", loose || !packs ? t("{n} loose", { n: loose }) : ""].filter(Boolean).join(" + "));
  };
}
type Tone = "error" | "warn" | "info" | "plain";
const TONES: Record<Tone, string> = { error: "bg-error-soft text-error border-error/30", warn: "bg-warn-soft text-warn border-warn/30", info: "bg-info-soft text-info border-info/30", plain: "bg-white text-muted border-line-strong" };
export function Badge({ tone = "plain", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[13px] font-semibold whitespace-nowrap ${TONES[tone]}`}>{children}</span>;
}
export function ExpiryBadge({ date, today }: { date: string; today: string }) {
  const t = useT(), days = daysBetween(today, date);
  if (days < 0) return <Badge tone="error"><XCircle size={14} aria-hidden />{t("Expired")}</Badge>;
  if (days <= 90) return <Badge tone={days <= 60 ? "warn" : "plain"}><AlertTriangle size={14} aria-hidden />{days === 0 ? t("Last day today") : t("{n} days left", { n: days })}</Badge>;
  return <Badge><CheckCircle2 size={14} aria-hidden />{t("Valid")}</Badge>;
}
const NOTICE = { error: XCircle, warn: AlertTriangle, info: Info, plain: CheckCircle2 };
export function Notice({ tone = "info", children, action }: { tone?: Tone; children: ReactNode; action?: ReactNode }) {
  const Icon = NOTICE[tone];
  return <div role={tone === "error" ? "alert" : "status"} className={`flex flex-wrap items-center gap-3 rounded-control border px-4 py-3 text-[15px] ${TONES[tone]}`}><Icon size={20} className="shrink-0" aria-hidden /><div className="min-w-0 flex-1 basis-52">{children}</div>{action}</div>;
}

// --- Page parts ---
export function Page({ title, action, back, children }: { title: string; action?: ReactNode; back?: string; children: ReactNode }) {
  const t = useT();
  const navigate = useNavigate(), seen = useLocation().key !== "default";
  useEffect(() => { document.title = `${title} | Arogya`; }, [title]);
  return <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 lg:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">{back && <Button onClick={() => (seen ? navigate(-1) : navigate(back))}><ArrowLeft size={20} aria-hidden />{t("Back")}</Button>}<h1 className="min-w-0 text-2xl leading-8 font-bold break-words">{title}</h1></div>{action && <div className="flex flex-wrap gap-2">{action}</div>}</header>{children}
  </div>;
}
export function Section({ title, action, children, className = "" }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}><div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3"><h2 className="text-lg font-semibold">{title}</h2>{action}</div>{children}</section>;
}
export function Tabs({ items }: { items: { to: string; label: string; active: boolean }[] }) {
  return <nav className="flex flex-wrap gap-2" aria-label="Section">{items.map((i) => <Link key={i.to} to={i.to} aria-current={i.active ? "page" : undefined} className={`btn inline-flex min-h-10 items-center rounded-control border px-4 font-semibold ${i.active ? "border-primary bg-primary text-white" : "border-line-strong bg-white text-ink hover:border-primary hover:bg-primary-soft"}`}>{i.label}</Link>)}</nav>;
}
export type HighlightPoint = [LucideIcon, string] | false;
/** The green panel: one big number, and what stands out beside it. */
export function Highlight({ title, period, label, value, change, points }: { title: string; period: string; label: string; value: string; change?: { down: boolean; text: string } | undefined; points: HighlightPoint[] }) {
  const id = useId(), Arrow = change?.down ? ArrowDownRight : ArrowUpRight, list = points.filter((p) => p !== false);
  return <section aria-labelledby={id} className="grid overflow-hidden rounded-card bg-primary text-white lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
    <div className="flex flex-col gap-1 p-5 sm:p-6"><h2 id={id} className="text-lg font-semibold">{title}</h2><p>{period}</p><p className="mt-4 font-semibold">{label}</p><p className="text-[32px] leading-11 font-bold break-words tabular-nums sm:text-[44px] sm:leading-14" data-testid="highlight">{value}</p>
      {change && <p className="mt-2 inline-flex items-center gap-2 self-start rounded-full bg-white px-3 py-1 text-sm font-semibold text-primary-dark"><Arrow size={18} aria-hidden />{change.text}</p>}</div>
    {list.length > 0 && <ul className="flex flex-col justify-center gap-4 border-t border-white/30 p-5 sm:p-6 lg:my-6 lg:border-t-0 lg:border-l lg:py-0">{list.map(([Icon, text]) => <li key={text} className="flex items-start gap-3"><Icon size={24} className="mt-0.5 shrink-0" aria-hidden /><span className="min-w-0 text-[17px] leading-7 break-words">{text}</span></li>)}</ul>}</section>;
}
export const Stat = ({ label, children }: { label: string; children: ReactNode }) => <div className="card p-4"><dt className="text-sm font-semibold text-muted">{label}</dt><dd className="text-xl leading-9 font-bold tabular-nums">{children}</dd></div>;
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) { return <div className="flex flex-col items-center gap-3 px-4 py-10 text-center text-muted"><p>{children}</p>{action}</div>; }

interface QueryLike<T> { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown }
/** Loading and error states for anything that comes from the server. */
export function Loaded<T>({ q, children }: { q: QueryLike<T>; children: (data: T) => ReactNode }) {
  const t = useT(), text = useErrorText();
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.isPending) return <p role="status" className="flex items-center gap-2 p-6 text-muted"><LoaderCircle size={20} className="animate-spin" aria-hidden />{t("Loading")}</p>;
  return <Notice tone="error" action={<Button onClick={() => q.refetch()}>{t("Try again")}</Button>}>{text(q.error)}</Notice>;
}
export interface Column<T> { label: string; num?: boolean; /** Gives the value to sort by. Leave out if the server has more rows than are shown. */ sort?: (row: T) => string | number | null | undefined; cell: (row: T) => ReactNode }
export function Table<T>({ columns, rows, rowKey, empty, foot, caption }: { columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string | number; empty: ReactNode; foot?: ReactNode[]; caption: string }) {
  const t = useT(), [by, setBy] = useState<{ i: number; down: boolean } | null>(null), pick = by && columns[by.i]?.sort;
  if (!rows.length) return <Empty>{empty}</Empty>;
  // Rows with nothing in the column stay last.
  const sorted = pick ? [...rows].sort((x, y) => { const a = pick(x), b = pick(y); if (a === b) return 0; if (a === null || a === undefined || a === "") return 1; if (b === null || b === undefined || b === "") return -1; const n = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" }); return by.down ? -n : n; }) : rows;
  const can = columns.flatMap((c, i) => (c.sort ? [i] : []));
  return <>{can.length > 0 && <div className="border-b border-line p-4 md:hidden"><SelectField label={t("Sort by")} value={by ? `${by.i}${by.down ? "d" : "u"}` : ""} onChange={(v) => setBy(v ? { i: parseInt(v), down: v.endsWith("d") } : null)} options={[["", t("Usual order")], ...can.flatMap((i): [string, string][] => [[i + "u", t("{name}, lowest first", { name: columns[i]!.label })], [i + "d", t("{name}, highest first", { name: columns[i]!.label })]])]} /></div>}<div className="md:overflow-x-auto"><table className="tbl"><caption className="sr-only">{caption}</caption>
    <thead><tr>{columns.map((c, i) => <th key={i} scope="col" aria-sort={by?.i === i ? (by.down ? "descending" : "ascending") : undefined} className={c.num ? "num" : ""}>{c.sort ? <button type="button" onClick={() => setBy((o) => (o?.i !== i ? { i, down: !!c.num } : { i, down: !o.down }))} className={`-mx-1 inline-flex min-h-8 items-center gap-1 rounded-control px-1 hover:bg-primary-soft hover:text-primary ${by?.i === i ? "text-primary" : ""} ${c.num ? "flex-row-reverse text-right" : "text-left"}`}>{c.label}{by?.i !== i ? <ArrowUpDown size={14} className="shrink-0" aria-hidden /> : by.down ? <ArrowDown size={14} className="shrink-0" aria-hidden /> : <ArrowUp size={14} className="shrink-0" aria-hidden />}</button> : c.label || <span className="sr-only">-</span>}</th>)}</tr></thead>
    <tbody>{sorted.map((r) => <tr key={rowKey(r)}>{columns.map((c, i) => <td key={i} data-label={c.label} className={c.num ? "num" : ""}>{c.cell(r)}</td>)}</tr>)}</tbody>
    {foot && <tfoot><tr>{foot.map((f, i) => <td key={i} data-label={i === 0 ? "" : columns[i]!.label} className={columns[i]!.num ? "num" : ""}>{f}</td>)}</tr></tfoot>}
  </table></div></>;
}
export function Pager({ offset, size, more, onChange }: { offset: number; size: number; more: boolean; onChange: (n: number) => void }) {
  const t = useT();
  return offset || more ? <div className="flex justify-between gap-2 border-t border-line p-3"><Button disabled={!offset} onClick={() => onChange(Math.max(0, offset - size))}>{t("Previous")}</Button><Button disabled={!more} onClick={() => onChange(offset + size)}>{t("Next")}</Button></div> : null;
}

// --- Forms ---
export function useErrorText() {
  const t = useT();
  return useCallback((e: unknown) => { const x = e instanceof ApiError ? e : new ApiError("server_error"); return t(ERRORS[x.code] ?? ERRORS.server_error!, x.params); }, [t]);
}
export function Field({ id: given, label, error, hint, required, children }: { id?: string | undefined; label: string; error?: string | undefined; hint?: ReactNode; required?: boolean; children: (p: { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined; "aria-required": boolean | undefined }) => ReactNode }) {
  const own = useId(), id = given ?? own, t = useT();
  return <div className="flex min-w-0 flex-col gap-1"><label htmlFor={id} className="text-sm font-semibold">{label}{required && <span className="text-error" aria-hidden> *</span>}</label>
    {children({ id, "aria-invalid": !!error, "aria-describedby": error || hint ? id + "-d" : undefined, "aria-required": required || undefined })}
    {(error || hint) && <p id={id + "-d"} className={`text-[13px] leading-5 ${error ? "font-semibold text-error" : "text-muted"}`}>{error ? t(ERRORS[error] ?? ERRORS.invalid!) : hint}</p>}</div>;
}
type InputProps = Omit<ComponentProps<"input">, "onChange" | "value"> & { label: string; value: string; onChange: (v: string) => void; error?: string | undefined; hint?: ReactNode };
export function TextField({ label, value, onChange, error, hint, required, className = "", ...p }: InputProps) {
  return <Field id={p.id} label={label} error={error} hint={hint} required={!!required}>{(a) => <input {...p} {...a} value={value} onChange={(e) => onChange(e.target.value)} className={`input ${className}`} />}</Field>;
}
export const MoneyField = (p: InputProps) => <TextField inputMode="decimal" autoComplete="off" {...p} className="num" />;
export const NumberField = (p: InputProps) => <TextField inputMode="numeric" autoComplete="off" {...p} className="num" />;
export function DateField(p: InputProps) {
  const t = useT();
  return <TextField type="date" {...p} hint={p.value ? formatBs(p.value, t.lang) : p.hint} />;
}
export function SelectField({ label, value, onChange, options, error, hint, required, ...p }: Omit<ComponentProps<"select">, "onChange"> & { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; error?: string | undefined; hint?: ReactNode }) {
  return <Field label={label} error={error} hint={hint} required={!!required}>{(a) => <select {...a} {...p} value={value} onChange={(e) => onChange(e.target.value)} className="input">{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>;
}
export function Check({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex min-h-10 cursor-pointer items-center gap-3"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-5 shrink-0 accent-primary" /><span>{label}</span></label>;
}
/** Form values and the errors beside them. Changing a field clears its error. */
export function useForm<T extends object>(initial: T) {
  const [v, setV] = useState(initial), [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof T>(k: K) => (x: T[K]) => { setV((o) => ({ ...o, [k]: x })); setErrors(({ [k as string]: _gone, ...rest }) => rest); };
  /** Runs the shared rules in the browser. The server runs the same ones again. */
  const check = <O,>(schema: ZodType<O, unknown>, data: unknown): O | null => {
    const r = schema.safeParse(data);
    if (r.success) { setErrors({}); return r.data; }
    setErrors(Object.fromEntries(r.error.issues.map((i) => [i.path.join("."), /^[a-z_]+$/.test(i.message) ? i.message : "invalid"])));
    return null;
  };
  return { v, set, setV, errors, setErrors, check };
}
export function useSave<A, R>(save: (a: A) => Promise<R>, o: { done?: string; keepPage?: boolean; onDone?: (r: R, a: A) => void; form?: { setErrors: (e: Record<string, string>) => void } } = {}) {
  const client = useQueryClient(), toast = useToast(), text = useErrorText();
  const m = useMutation({
    mutationFn: save, networkMode: "always",
    onSuccess: async (r, a) => { if (!o.keepPage) await client.invalidateQueries(); if (o.done) toast(o.done); o.onDone?.(r, a); },
    onError: (e) => { if (e instanceof ApiError && Object.keys(e.fields).length) o.form?.setErrors(e.fields); },
  });
  return { run: (a: A) => { if (!m.isPending) m.mutate(a); }, busy: m.isPending, reset: m.reset, error: m.error, message: m.error ? <Notice tone="error">{text(m.error)}</Notice> : null };
}
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), t = useT(), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.querySelector<HTMLElement>("[data-first], input, select, textarea")?.focus(); return () => d.close(); }, []);
  return <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onKeyDown={(e) => e.stopPropagation()} className={`m-auto max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] rounded-card bg-white p-0 text-ink shadow-float ${wide ? "max-w-3xl" : "max-w-lg"}`}>
    <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3"><h2 id={id} className="text-lg font-semibold">{title}</h2><button type="button" onClick={onClose} aria-label={t("Close")} className="grid size-10 place-items-center rounded-control hover:bg-page"><X size={20} aria-hidden /></button></div>
    <div className="p-5">{children}</div></dialog>;
}
/** A form with its error message and buttons. Enter saves. */
export function Form({ onSave, save, label, onCancel, danger, children }: { onSave: () => void; save: { busy: boolean; message: ReactNode }; label: string; onCancel?: () => void; danger?: boolean; children: ReactNode }) {
  const t = useT();
  return <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); onSave(); }}>{children}{save.message}
    <div className="flex flex-wrap justify-end gap-2">{onCancel && <Button onClick={onCancel}>{t("Cancel")}</Button>}<Button type="submit" variant={danger ? "danger" : "primary"} busy={save.busy}>{label}</Button></div></form>;
}
/** Confirms an action that cannot be undone, and asks for the reason that goes in the audit log. */
export function ReasonDialog({ title, text, label, onClose, run, done }: { title: string; text: string; label: string; onClose: () => void; run: (reason: string) => Promise<unknown>; done: string }) {
  const t = useT(), f = useForm({ reason: "" }), save = useSave(run, { done, onDone: onClose, form: f });
  return <Dialog title={title} onClose={onClose}><Form danger label={label} save={save} onCancel={onClose} onSave={() => (f.v.reason.trim() ? save.run(f.v.reason.trim()) : f.setErrors({ reason: "required" }))}><p>{text}</p><TextField label={t("Reason")} required value={f.v.reason} onChange={f.set("reason")} error={f.errors.reason} maxLength={300} /></Form></Dialog>;
}
export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <div className="relative"><Search size={18} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" /><input type="search" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} placeholder={label} className="input pl-10!" /></div>;
}
export function useDebounced<T>(value: T, ms = 120) { const [v, set] = useState(value); useEffect(() => { const x = setTimeout(() => set(value), ms); return () => clearTimeout(x); }, [value, ms]); return v; }

// --- Messages that appear for a moment ---
const ToastContext = createContext<(text: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<{ id: number; text: string }[]>([]), n = useRef(0);
  const show = useCallback((text: string) => { const id = ++n.current; setList((l) => [...l.slice(-2), { id, text }]); setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 5000); }, []);
  return <ToastContext value={show}>{children}<div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 lg:bottom-6">{list.map((x) => <p key={x.id} className="flex items-center gap-2 rounded-control bg-ink px-4 py-3 text-white shadow-float"><CheckCircle2 size={18} aria-hidden />{x.text}</p>)}</div></ToastContext>;
}

import { Download, FileSpreadsheet, FileText, FileType, ListFilter, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { msg, useT } from "./i18n.ts";
import { Button, DateField, Dialog, SearchBox, SelectField, useDebounced } from "./ui.tsx";

/** Filters are kept in the page address, so the Back button returns to the same list. */
export function useFilters<K extends string>(start: Record<K, string>) {
  const [params, setParams] = useSearchParams(), [v, setV] = useState(() => Object.fromEntries(Object.entries<string>(start).map(([k, d]) => [k, params.get(k) ?? d])) as Record<K, string>);
  const keep = JSON.stringify(v);
  useEffect(() => { setParams((old) => { const n = new URLSearchParams(old); for (const [k, x] of Object.entries<string>(JSON.parse(keep))) if (x === start[k as K]) n.delete(k); else n.set(k, x); return n; }, { replace: true, preventScrollReset: true }); }, [keep]);
  const set = useCallback((k: K) => (x: string) => setV((o) => ({ ...o, [k]: x, ...("offset" in o && k !== "offset" ? { offset: "0" } : {}) })), []);
  const active = (Object.keys(start) as K[]).filter((k) => k !== "offset" && v[k] !== start[k]).length, slow = useDebounced(v), wrongDates = "from" in v && "to" in v && !!(v as Record<string, string>).from && !!(v as Record<string, string>).to && (v as Record<string, string>).from! > (v as Record<string, string>).to!;
  /** What is sent to the server. */
  const query = new URLSearchParams(Object.entries<string>(slow).filter(([, x]) => x !== "")).toString();
  return { v, set, active, query, wrongDates, clear: () => setV(start) };
}
type Filters = { v: Record<string, string>; set: (k: never) => (x: string) => void; active: number; clear: () => void; wrongDates?: boolean };
export interface Choice { key: string; label: string; options: [string, string][] }
/** The box above every list: search, choices, dates, and how many were found. */
export function FilterBar({ f, search, choices = [], dates, max, children }: { f: Filters; search?: string; choices?: Choice[]; dates?: boolean; max?: string; children?: ReactNode }) {
  const t = useT(), set = f.set as (k: string) => (x: string) => void;
  return <section aria-label={t("Search and filters")} className="card flex flex-col gap-3 p-4">
    {search && <SearchBox label={search} value={f.v.q ?? ""} onChange={set("q")} />}
    <div className="grid grid-cols-2 items-start gap-3 md:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">{choices.map((c) => <SelectField key={c.key} label={c.label} value={f.v[c.key]!} onChange={set(c.key)} options={c.options} />)}
      {dates && <><DateField label={t("From")} value={f.v.from!} max={max} onChange={set("from")} error={f.wrongDates ? "date_order" : undefined} /><DateField label={t("To")} value={f.v.to!} max={max} onChange={set("to")} /></>}</div>
    {(children || f.active > 0) && <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-t border-line pt-3"><p role="status" className="flex items-center gap-2 font-semibold"><ListFilter size={18} className="text-primary" aria-hidden />{children}</p>{f.active > 0 && <Button onClick={f.clear}><X size={18} aria-hidden />{t("Clear filters")}</Button>}</div>}
  </section>;
}

const FILES = [
  { format: "xlsx", icon: FileSpreadsheet, name: msg("Excel file"), use: msg("Opens in Excel. Best for adding up, sorting and keeping records.") },
  { format: "pdf", icon: FileText, name: msg("PDF file"), use: msg("Opens on any phone or computer. Best for reading, printing and sending to someone.") },
  { format: "csv", icon: FileType, name: msg("CSV file"), use: msg("Plain text for other programs. Choose this only if someone asked for it.") },
] as const;
/** Says in plain words what each kind of file is for. */
export function DownloadButton({ name, query = "" }: { name: string; query?: string }) {
  const t = useT(), [open, setOpen] = useState(false);
  return <><Button onClick={() => setOpen(true)}><Download size={18} aria-hidden />{t("Download")}</Button>{open && <Dialog title={t("Choose a file type")} onClose={() => setOpen(false)}><ul className="flex flex-col gap-3">{FILES.map((x) => <li key={x.format}><a download href={`/api/download/${name}?format=${x.format}${query && "&" + query}`} onClick={() => setTimeout(() => setOpen(false), 300)} className="flex items-center gap-4 rounded-card border border-line-strong p-4 hover:border-primary hover:bg-primary-soft"><x.icon size={32} className="shrink-0 text-primary" aria-hidden /><span><span className="block text-lg font-semibold">{t(x.name)}</span><span className="text-sm text-muted">{t(x.use)}</span></span></a></li>)}</ul></Dialog>}</>;
}

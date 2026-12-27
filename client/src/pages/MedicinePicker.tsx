import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { medicineInput } from "@shared/schemas.ts";
import type { MedicineRow } from "../../../server/src/services/stock.ts";
import { get, post, put } from "../api.ts";
import { useT } from "../i18n.ts";
import { Badge, Button, Check, Dialog, Form, Money, NumberField, TextField, useDebounced, useErrorText, useForm, useMe, useSave, useUnits } from "../ui.tsx";

export type Medicine = MedicineRow;
export const medicineName = (m: { brandName: string; strength: string; form: string }) => [m.brandName, m.strength, m.form].filter(Boolean).join(" ");

/** Search by brand, generic name or barcode. A scanner types the code and presses Enter, so Enter waits for the search. */
export function MedicinePicker({ onPick, handle, onAddNew, label }: { onPick: (m: Medicine) => void; handle?: Ref<{ focus: () => void }>; onAddNew?: () => void; label: string }) {
  const t = useT(), units = useUnits(), text = useErrorText(), id = useId(), input = useRef<HTMLInputElement>(null), [q, setQ] = useState(""), [open, setOpen] = useState(false), [at, setAt] = useState(0), [note, setNote] = useState("");
  const slow = useDebounced(q, 80), load = (s: string) => get<{ rows: Medicine[] }>("/medicines?q=" + encodeURIComponent(s));
  const r = useQuery({ queryKey: ["medicines", "pick", slow], queryFn: () => load(slow), enabled: open && slow.trim() !== "", placeholderData: keepPreviousData });
  useImperativeHandle(handle, () => ({ focus: () => { input.current?.focus(); input.current?.select(); } }), []);
  const rows = q.trim() && r.data ? r.data.rows : [], show = open && q.trim() !== "";
  const pick = (m: Medicine) => { setQ(""); setOpen(false); setAt(0); setNote(""); onPick(m); };
  const enter = async () => {
    const wanted = q.trim(); if (!wanted) return;
    if (slow === q && r.data && !r.isPlaceholderData) { if (rows[at]) pick(rows[at]!); return; }
    try { const f = (await load(wanted)).rows, exact = f.find((m) => m.barcode === wanted); if (exact ?? f[0]) pick((exact ?? f[0])!); else setNote(t("No medicine found")); } catch (e) { setNote(text(e)); }
  };
  return <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <label htmlFor={id} className="text-sm font-semibold">{label}</label>
    <input ref={input} id={id} role="combobox" aria-expanded={show} aria-controls={id + "-l"} aria-activedescendant={show && rows[at] ? `${id}-${at}` : undefined} aria-autocomplete="list" autoComplete="off" value={q} placeholder={t("Brand, generic name or barcode")} className="input"
      onChange={(e) => { setQ(e.target.value); setOpen(true); setAt(0); setNote(""); }} onFocus={() => setOpen(true)}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setAt((i) => Math.min(i + 1, rows.length - 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
        else if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); void enter(); } else if (e.key === "Escape" && show) { e.stopPropagation(); setOpen(false); }
      }} />
    {note && <p role="alert" className="text-sm font-semibold text-error">{note}</p>}
    {show && <div className="absolute z-20 mt-1 max-h-96 w-full overflow-y-auto rounded-card border border-line bg-white shadow-float">
      <ul id={id + "-l"} role="listbox" aria-label={label}>{rows.map((m, i) => <li key={m.id} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(m)} onMouseMove={() => setAt(i)} ref={i === at ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined} className={`flex cursor-pointer flex-wrap items-center justify-between gap-x-4 px-3 py-2 ${i === at ? "bg-primary-soft" : ""}`}>
        <span className="min-w-0"><span className="font-semibold">{medicineName(m)}</span>{!!m.prescriptionRequired && <> <Badge tone="info">Rx</Badge></>}<br /><span className="text-[13px] text-muted">{[m.genericName, m.shelfLocation && t("Shelf {name}", { name: m.shelfLocation })].filter(Boolean).join(" · ")}</span></span>
        <span className="text-right text-sm">{m.stockUnits ? units(m.stockUnits, m.unitsPerPack) : <span className="font-semibold text-error">{t("Out of stock")}</span>}{m.sellPackPaisa !== null && <><br /><Money paisa={m.sellPackPaisa} /></>}</span></li>)}</ul>
      {r.isError && <p className="p-3 text-error">{text(r.error)}</p>}{!rows.length && !r.isError && <p className="p-3 text-muted">{r.isFetching || slow !== q ? t("Searching") : t("No medicine found")}</p>}
      {onAddNew && <div className="border-t border-line p-2"><Button variant="quiet" onMouseDown={(e) => e.preventDefault()} onClick={() => { setOpen(false); onAddNew(); }}>{t("Add a new medicine")}</Button></div>}</div>}
  </div>;
}

export interface MedicineRecord { id: number; brandName: string; genericName: string; strength: string; form: string; manufacturer: string; category: string; shelfLocation: string; barcode: string | null; unitsPerPack: number; reorderLevelUnits: number; prescriptionRequired: boolean; isActive: boolean }
export function MedicineDialog({ medicine: m, onClose, onSaved }: { medicine?: MedicineRecord; onClose: () => void; onSaved?: (id: number) => void }) {
  const t = useT(), me = useMe();
  const f = useForm({ brandName: m?.brandName ?? "", genericName: m?.genericName ?? "", strength: m?.strength ?? "", form: m?.form ?? "", manufacturer: m?.manufacturer ?? "", category: m?.category ?? "", shelfLocation: m?.shelfLocation ?? "", barcode: m?.barcode ?? "", unitsPerPack: m ? String(m.unitsPerPack) : "", reorderLevelUnits: String(m?.reorderLevelUnits ?? 0), prescriptionRequired: m?.prescriptionRequired ?? false, isActive: m?.isActive ?? true });
  const save = useSave((b: object) => (m ? put<{ id: number }>("/medicines/" + m.id, b) : post<{ id: number }>("/medicines", b)), { done: t("Medicine saved"), form: f, onDone: (r) => { onSaved?.(m?.id ?? r.id); onClose(); } });
  const field = (k: "brandName" | "genericName" | "strength" | "form" | "manufacturer" | "category" | "shelfLocation" | "barcode", label: string, p: object = {}) => <TextField label={label} value={f.v[k]} onChange={f.set(k)} error={f.errors[k]} autoComplete="off" {...p} />;
  const n = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s) : NaN);
  return <Dialog wide title={m ? t("Edit medicine") : t("Add a new medicine")} onClose={onClose}><Form label={t("Save medicine")} save={save} onCancel={onClose} onSave={() => { const b = f.check(medicineInput, { ...f.v, unitsPerPack: n(f.v.unitsPerPack), reorderLevelUnits: n(f.v.reorderLevelUnits) }); if (b) save.run(b); }}>
    <div className="grid gap-4 sm:grid-cols-2">{field("brandName", t("Brand name"), { required: true })}{field("genericName", t("Generic name"))}{field("strength", t("Strength"), { placeholder: "500 mg" })}{field("form", t("Form"), { placeholder: t("tablet, syrup, cream") })}{field("manufacturer", t("Manufacturer"))}{field("category", t("Category"))}{field("shelfLocation", t("Shelf location"))}{field("barcode", t("Barcode"))}
      <NumberField label={t("Units per pack")} required value={f.v.unitsPerPack} onChange={f.set("unitsPerPack")} error={f.errors.unitsPerPack} disabled={!!m && !me.can("price.edit")} hint={t("Tablets in one strip. Use 1 for a bottle or tube.")} /><NumberField label={t("Reorder level")} value={f.v.reorderLevelUnits} onChange={f.set("reorderLevelUnits")} error={f.errors.reorderLevelUnits} hint={t("In single units. Use 0 for no alert.")} /></div>
    <Check label={t("Prescription required")} checked={f.v.prescriptionRequired} onChange={f.set("prescriptionRequired")} />{m && <Check label={t("In use. Clear this to hide the medicine from sales.")} checked={f.v.isActive} onChange={f.set("isActive")} />}
  </Form></Dialog>;
}

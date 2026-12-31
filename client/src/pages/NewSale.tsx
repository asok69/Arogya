import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ReceiptText, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { customerInput, type PayMethod, type QuoteInput } from "@shared/schemas.ts";
import { formatRs, parseRs } from "@shared/money.ts";
import type { Quote, QuoteLine } from "../../../server/src/services/sales.ts";
import { get, newKey, post } from "../api.ts";
import { ERRORS } from "../errors.ts";
import { msg, useT } from "../i18n.ts";
import { usePrintBill } from "../Receipt.tsx";
import { Badge, Button, Check, DateField, Dialog, Empty, Form, LinkButton, Money, MoneyField, Notice, NumberField, Page, SearchBox, SelectField, TextField, TextLink, useDebounced, useErrorText, useForm, useMe, useSave, useUnits } from "../ui.tsx";
import { LatestSales } from "./Bills.tsx";
import { medicineName, MedicinePicker, type Medicine } from "./MedicinePicker.tsx";

interface Line { key: number; medicineId: number; name: string; unitsPerPack: number; packs: string; loose: string; batchId: number | null }
type Pay = PayMethod | "udharo" | "mix";
interface CustomerRow { id: number; name: string; phone: string; balancePaisa: number; isActive: number }
interface Draft { lines: Line[]; discount: string; customer: CustomerRow | null; pay: Pay; mix: Record<PayMethod, string>; received: string; rx: { seen: boolean; prescriber: string; date: string }; key: string }
const fresh = (): Draft => ({ lines: [], discount: "", customer: null, pay: "cash", mix: { cash: "", esewa: "", khalti: "" }, received: "", rx: { seen: false, prescriber: "", date: "" }, key: newKey() });
/** Kept outside the page, so opening another page does not lose an unfinished bill. */
let kept: Draft | null = null, nextKey = 1;
export const clearDraft = () => { kept = null; };
const whole = (s: string) => (s.trim() === "" ? 0 : /^\d{1,7}$/.test(s.trim()) ? Number(s) : NaN);
const lineUnits = (l: Line) => whole(l.packs) * l.unitsPerPack + whole(l.loose);
const METHODS: [Pay, string][] = [["cash", msg("Cash")], ["esewa", "eSewa"], ["khalti", "Khalti"], ["udharo", msg("Credit (Udharo)")], ["mix", msg("Mix")]];

export function NewSale() {
  const t = useT(), me = useMe(), text = useErrorText(), print = usePrintBill(), units = useUnits();
  const [d, setD] = useState<Draft>(() => kept ?? fresh()), [picking, setPicking] = useState(false), [last, setLast] = useState<{ id: number; billNo: string } | null>(null), [problem, setProblem] = useState<string | null>(null);
  const search = useRef<{ focus: () => void }>(null), pay = useRef<HTMLFieldSetElement>(null), rxBox = useRef<HTMLElement>(null);
  const change = useCallback((p: Partial<Draft> | ((o: Draft) => Partial<Draft>)) => { setProblem(null); setD((o) => ({ ...o, ...(typeof p === "function" ? p(o) : p) })); }, []);
  useEffect(() => { kept = d.lines.length ? d : null; if (!d.lines.length) return; const warn = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", warn); return () => removeEventListener("beforeunload", warn); }, [d]);
  useEffect(() => search.current?.focus(), []);

  const badLine = d.lines.find((l) => !(lineUnits(l) > 0)), discountPaisa = d.discount.trim() ? parseRs(d.discount) : 0;
  const input: QuoteInput = { items: d.lines.filter((l) => lineUnits(l) > 0).map((l) => ({ medicineId: l.medicineId, units: lineUnits(l), batchId: l.batchId })), discountPaisa: discountPaisa ?? 0 };
  const asked = useDebounced(JSON.stringify(input), 60);
  const q = useQuery({ queryKey: ["quote", asked], queryFn: () => post<Quote>("/quote", JSON.parse(asked)), enabled: input.items.length > 0, placeholderData: keepPreviousData });
  const current = q.data && !q.isPlaceholderData && asked === JSON.stringify(input) ? q.data : null, quote = d.lines.length ? q.data : undefined, total = quote?.totalPaisa ?? 0;
  const quoted = new Map<number, QuoteLine>(); if (quote) d.lines.filter((l) => lineUnits(l) > 0).forEach((l, i) => { const x = quote.lines[i]; if (x?.medicineId === l.medicineId) quoted.set(l.key, x); });
  const needsRx = !!quote?.lines.some((l) => l.prescriptionRequired);
  const mixed = (["cash", "esewa", "khalti"] as const).map((m) => ({ method: m, amountPaisa: d.mix[m].trim() ? parseRs(d.mix[m]) : 0 })), mixBad = mixed.some((m) => m.amountPaisa === null);
  // Cash below the total, even 0, is a part payment. The rest goes to the customer's credit. An empty box means the exact amount.
  const received = parseRs(d.received), typed = d.pay === "cash" && d.received.trim() !== "", receivedBad = typed && received === null, short = typed && received !== null && received < total;
  const payments = d.pay === "udharo" ? [] : short ? (received ? [{ method: "cash" as const, amountPaisa: received }] : []) : d.pay === "mix" ? mixed.filter((m) => m.amountPaisa).map((m) => ({ method: m.method, amountPaisa: m.amountPaisa! })) : total ? [{ method: d.pay, amountPaisa: total }] : [];
  const credit = total - payments.reduce((a, p) => a + p.amountPaisa, 0);

  // Staff see their limit before they reach it. The owner may pass it, and is told so.
  const percent = me.config.limits.staffDiscountPercent, most = Math.floor(((quote?.grossPaisa ?? 0) * percent) / 100), free = me.user.role === "owner", over = discountPaisa !== null && !!quote && discountPaisa > quote.grossPaisa;
  const discountHint = over ? <span className="font-semibold text-error">{t(ERRORS.discount_too_big!)}</span> : free ? (quote && discountPaisa && discountPaisa > most ? <span className="font-semibold text-warn">{t("Above the staff limit of {percent}%. Allowed because you are the owner.", { percent })}</span> : undefined)
    : quote && discountPaisa && discountPaisa > most ? <span className="font-semibold text-error">{t(ERRORS.discount_limit!, { percent })} {t("The most for this bill is {amount}.", { amount: formatRs(most) })}</span> : quote ? t("You can give up to {amount} ({percent}%).", { amount: formatRs(most), percent }) : t("You can give up to {percent}%.", { percent });

  const save = useSave(async (o: { print: boolean }) => {
    // Ask again, so the total being saved is the one for the bill as it is now.
    const now = current ?? (await post<Quote>("/quote", input));
    if (now.totalPaisa !== total) throw new Error("changed");
    const rx = { seen: true, prescriber: d.rx.prescriber, date: d.rx.date || me.today };
    const r = await post<{ id: number }>("/sales", { ...input, items: input.items.map((i, n) => ({ ...i, prescription: now.lines[n]!.prescriptionRequired ? rx : null })), customerId: d.customer?.id ?? null, payments, expectedTotalPaisa: total, idempotencyKey: d.key });
    return { ...r, print: o.print };
  }, {
    done: t("Bill saved"),
    onDone: async (r) => { kept = null; setD(fresh()); setProblem(null); search.current?.focus(); const s = await get<{ sale: { fiscalYear: string; billSeq: number } }>("/sales/" + r.id); setLast({ id: r.id, billNo: `${s.sale.fiscalYear}-${String(s.sale.billSeq).padStart(6, "0")}` }); if (r.print) await print(r.id); },
  });
  const submit = (doPrint: boolean) => {
    const stop = (code: string, p?: Record<string, string | number>) => setProblem(t(ERRORS[code]!, p));
    if (!d.lines.length) return stop("no_items");
    if (badLine) return setProblem(t("Enter a quantity for {name}.", { name: badLine.name }));
    if (discountPaisa === null || mixBad || receivedBad) return stop("money");
    if (!quote) return;
    if (over) return stop("discount_too_big");
    if (!free && discountPaisa > most) return stop("discount_limit", { percent });
    if (needsRx && (!d.rx.seen || !d.rx.prescriber.trim())) { rxBox.current?.querySelector<HTMLElement>("input")?.focus(); return stop("prescription_needed", { name: quote.lines.find((l) => l.prescriptionRequired)!.name }); }
    if (credit < 0) return stop("paid_too_much");
    if (credit > 0 && !d.customer) { setPicking(true); return stop("customer_needed"); }
    setProblem(null); setLast(null); save.run({ print: doPrint });
  };
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "F2") search.current?.focus(); else if (e.key === "F8") setPicking(true); else if (e.key === "F9") pay.current?.querySelector<HTMLElement>("input:checked")?.focus(); else if (e.key === "Enter" && e.ctrlKey) submit(true); else return;
    e.preventDefault();
  };
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, []);

  const add = (m: Medicine) => {
    const key = nextKey++;
    // The quantity box must exist before the next key is pressed, so a fast typist loses nothing.
    flushSync(() => change((o) => ({ lines: [...o.lines, { key, medicineId: m.id, name: medicineName(m), unitsPerPack: m.unitsPerPack, packs: "1", loose: "", batchId: null }] })));
    const x = document.getElementById("qty-" + key) as HTMLInputElement | null; x?.focus(); x?.select();
  };
  const edit = (key: number, p: Partial<Line>) => change((o) => ({ lines: o.lines.map((l) => (l.key === key ? { ...l, ...p } : l)) }));
  const back = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.ctrlKey) { e.preventDefault(); search.current?.focus(); } };

  return <Page title={t("New Sale")} action={<LinkButton to="/bills"><ReceiptText size={18} aria-hidden />{t("Find a bill")}</LinkButton>}>
    {last && <Notice action={<><Button onClick={() => print(last.id)}>{t("Print again")}</Button><TextLink to={"/bills/" + last.id}>{t("Open bill")}</TextLink></>}>{t("Bill {no} was saved.", { no: last.billNo })}</Notice>}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-4"><div className="card p-4"><MedicinePicker label={t("Add medicine (F2)")} handle={search} onPick={add} /></div>
        <section aria-label={t("Items")} className="card">{!d.lines.length ? <Empty>{t("Search or scan a medicine to start the bill.")}</Empty> : <ul className="divide-y divide-line">{d.lines.map((l) => { const x = quoted.get(l.key); return <li key={l.key} className="flex flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold">{l.name} {x?.prescriptionRequired && <Badge tone="info">Rx</Badge>}</p><p className="text-sm text-muted">{x?.shelfLocation && t("Shelf {name}", { name: x.shelfLocation }) + " · "}{x && t("In stock: {n}", { n: units(x.availableUnits, l.unitsPerPack) })}</p></div><p className="num text-lg font-bold">{x ? <Money paisa={x.grossPaisa} /> : ""}</p></div>
          <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-[96px_96px_minmax(0,1fr)_auto]">
            <NumberField label={l.unitsPerPack === 1 ? t("Units") : t("Packs of {n}", { n: l.unitsPerPack })} value={l.packs} onChange={(v) => edit(l.key, { packs: v })} onKeyDown={back} onFocus={(e) => e.target.select()} id={"qty-" + l.key} error={whole(l.packs) >= 0 ? undefined : "whole_number"} />
            {l.unitsPerPack > 1 ? <NumberField label={t("Loose")} value={l.loose} onChange={(v) => edit(l.key, { loose: v })} onKeyDown={back} onFocus={(e) => e.target.select()} error={whole(l.loose) >= 0 ? undefined : "whole_number"} /> : <span />}
            <div className="col-span-2 sm:col-span-1"><SelectField label={t("Batch")} value={String(l.batchId ?? "")} onChange={(v) => edit(l.key, { batchId: v ? Number(v) : null })} options={[["", t("Automatic, earliest expiry first")], ...(x?.choices ?? []).map((b): [string, string] => [String(b.id), t("{batch}, expiry {date}, {n} units", { batch: b.batchNo, date: b.expiryDate.slice(0, 7), n: b.qtyOnHand })])]} /></div>
            <Button variant="quiet" className="self-end" aria-label={t("Remove {name}", { name: l.name })} onClick={() => { change((o) => ({ lines: o.lines.filter((y) => y.key !== l.key) })); search.current?.focus(); }}><Trash2 size={18} aria-hidden /></Button></div>
          {!!x?.parts.length && <p className="text-[13px] text-muted">{x.parts.map((p) => t("{n} from batch {batch}, expiry {date}", { n: units(p.units, p.unitsPerPack), batch: p.batchNo, date: p.expiryDate.slice(0, 7) })).join(" · ")}</p>}
          {x?.problem && <><Notice tone="error">{x.problem === "not_enough_stock" ? t("Only {n} available. Change the quantity.", { n: units(x.availableUnits, l.unitsPerPack) }) : t(ERRORS[x.problem]!)}</Notice><SameGeneric id={l.medicineId} onPick={add} /></>}</li>; })}</ul>}</section>
        {needsRx && <section ref={rxBox} aria-labelledby="rx" className="card flex flex-col gap-3 p-4"><h2 id="rx" className="text-lg font-semibold">{t("Prescription")}</h2><Check label={t("I have seen the prescription")} checked={d.rx.seen} onChange={(seen) => change((o) => ({ rx: { ...o.rx, seen } }))} />
          <div className="grid gap-3 sm:grid-cols-2"><TextField label={t("Prescriber's name")} required value={d.rx.prescriber} onChange={(prescriber) => change((o) => ({ rx: { ...o.rx, prescriber } }))} maxLength={120} /><DateField label={t("Prescription date")} required value={d.rx.date || me.today} max={me.today} onChange={(date) => change((o) => ({ rx: { ...o.rx, date } }))} /></div></section>}
      </div>
      <section aria-label={t("Payment")} className="card flex flex-col gap-4 p-4 xl:sticky xl:top-18 xl:row-span-2">
        <div className="flex items-center justify-between gap-2"><div className="min-w-0"><p className="text-sm font-semibold">{t("Customer")}</p><p className="truncate">{d.customer ? `${d.customer.name} ${d.customer.phone}` : <span className="text-muted">{t("Not needed for a paid bill")}</span>}</p></div><div className="flex shrink-0">{d.customer && <Button variant="quiet" onClick={() => change({ customer: null })}>{t("Remove")}</Button>}<Button onClick={() => setPicking(true)}>{t("Choose (F8)")}</Button></div></div>
        <MoneyField label={t("Discount (Rs)")} value={d.discount} onChange={(discount) => change({ discount })} error={discountPaisa === null ? "money" : undefined} hint={discountHint} />
        {quote && (quote.discountPaisa > 0 || quote.roundingPaisa > 0) && <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm"><dt>{t("Before discount")}</dt><dd><Money paisa={quote.grossPaisa} /></dd><dt>{t("Discount")}</dt><dd className="num"><Money paisa={-quote.discountPaisa} /></dd>{quote.roundingPaisa > 0 && <><dt>{t("Rounding")}</dt><dd className="num"><Money paisa={-quote.roundingPaisa} /></dd></>}</dl>}
        <div className="flex items-baseline justify-between border-t border-line pt-3"><span className="text-lg font-semibold">{t("Total")}</span><output className="text-[32px] leading-10 font-bold tabular-nums" data-testid="total">{formatRs(total)}</output></div>
        <fieldset ref={pay}><legend className="mb-1 text-sm font-semibold">{t("Payment (F9)")}</legend><div className="grid grid-cols-3 gap-2">{METHODS.map(([m, label]) => <label key={m} className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-control border px-2 text-[15px] font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary ${m === "udharo" ? "col-span-2" : ""} ${d.pay === m ? "border-primary bg-primary-soft text-primary" : "border-line-strong"}`}><input type="radio" name="pay" checked={d.pay === m} onChange={() => change({ pay: m })} className="accent-primary" />{t(label)}</label>)}</div></fieldset>
        {d.pay === "cash" && <div><MoneyField label={t("Cash received (Rs)")} value={d.received} onChange={(received) => change({ received })} error={receivedBad ? "money" : undefined} hint={t("Leave empty if the exact amount was paid. If less was paid, the rest goes to Credit (Udharo).")} />{received !== null && typed && !short && total > 0 && <p className="mt-1 flex justify-between font-semibold"><span>{t("Change to give")}</span><Money paisa={received - total} /></p>}</div>}
        {d.pay === "mix" && <div className="grid gap-3">{mixed.map((m) => <MoneyField key={m.method} label={m.method === "cash" ? t("Cash") : m.method === "esewa" ? "eSewa" : "Khalti"} value={d.mix[m.method]} onChange={(v) => change((o) => ({ mix: { ...o.mix, [m.method]: v } }))} error={m.amountPaisa === null ? "money" : undefined} />)}</div>}
        {credit > 0 && total > 0 && <dl className="grid grid-cols-[1fr_auto] gap-y-1 rounded-control border border-warn/30 bg-warn-soft p-3" data-testid="credit">{!d.customer && <dd className="col-span-2 font-semibold text-warn">{t("Choose the customer who will pay this later.")}</dd>}{d.customer && <><dt>{t("Old balance")}</dt><dd className="num"><Money paisa={d.customer.balancePaisa} /></dd></>}<dt>{t("Credit (Udharo) on this bill")}</dt><dd className="num"><Money paisa={credit} /></dd>{d.customer && <><dt className="font-bold">{t("New balance")}</dt><dd className="num font-bold"><Money paisa={d.customer.balancePaisa + credit} /></dd></>}</dl>}
        {(problem || q.isError) && <Notice tone="error">{problem ?? text(q.error)}</Notice>}{save.error && !problem ? (save.error.message === "changed" ? <Notice tone="error">{t(ERRORS.total_changed!)}</Notice> : save.message) : null}
        <Button variant="primary" className="min-h-12!" busy={save.busy} onClick={() => submit(true)}>{t("Save and print")} <kbd className="font-sans text-[13px] font-normal">Ctrl + Enter</kbd></Button><Button disabled={save.busy} onClick={() => submit(false)}>{t("Save without printing")}</Button>
      </section><div className="min-w-0"><LatestSales /></div></div>
    {picking && <CustomerDialog onClose={() => setPicking(false)} onPick={(customer) => { change({ customer }); setPicking(false); requestAnimationFrame(() => pay.current?.querySelector<HTMLElement>("input:checked")?.focus()); }} />}
  </Page>;
}

function SameGeneric({ id, onPick }: { id: number; onPick: (m: Medicine) => void }) {
  const t = useT(), units = useUnits(), q = useQuery({ queryKey: ["same", id], queryFn: () => get<Medicine[]>(`/medicines/${id}/same-generic`) });
  if (!q.data?.length) return null;
  return <div className="rounded-control border border-line p-3"><p className="mb-1 text-sm font-semibold">{t("Same generic: pharmacist to confirm")}</p><ul>{q.data.map((m) => <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-1"><span>{medicineName(m)} <span className="text-sm text-muted">{units(m.stockUnits, m.unitsPerPack)}{m.shelfLocation && " · " + t("Shelf {name}", { name: m.shelfLocation })}</span></span><Button onClick={() => onPick(m)}>{t("Add {name}", { name: m.brandName })}</Button></li>)}</ul></div>;
}

export function CustomerDialog({ onClose, onPick }: { onClose: () => void; onPick: (c: CustomerRow) => void }) {
  const t = useT(), [text, setText] = useState(""), [adding, setAdding] = useState(false), slow = useDebounced(text), q = useQuery({ queryKey: ["customers", slow], queryFn: () => get<CustomerRow[]>("/customers?q=" + encodeURIComponent(slow)), placeholderData: keepPreviousData });
  const f = useForm({ name: "", phone: "", address: "" }), save = useSave(async (b: { name: string; phone: string }) => ({ id: (await post<{ id: number }>("/customers", b)).id, name: b.name, phone: b.phone, balancePaisa: 0, isActive: 1 }), { form: f, onDone: onPick });
  const rows = (q.data ?? []).filter((c) => c.isActive);
  return <Dialog title={adding ? t("Add a customer") : t("Choose a customer")} onClose={onClose}>{adding ? <Form label={t("Save customer")} save={save} onCancel={() => setAdding(false)} onSave={() => { const b = f.check(customerInput, f.v); if (b) save.run(b); }}><TextField label={t("Name")} required autoFocus value={f.v.name} onChange={f.set("name")} error={f.errors.name} /><TextField label={t("Phone")} type="tel" value={f.v.phone} onChange={f.set("phone")} error={f.errors.phone} /></Form>
    : <div className="flex flex-col gap-3" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && rows[0] && slow === text) { e.preventDefault(); onPick(rows[0]); } }}><SearchBox label={t("Name or phone")} value={text} onChange={setText} /><ul className="max-h-72 divide-y divide-line overflow-y-auto">{rows.slice(0, 30).map((c) => <li key={c.id}><button type="button" onClick={() => onPick(c)} className="flex min-h-12 w-full items-center justify-between gap-3 px-2 text-left hover:bg-primary-soft -outline-offset-2"><span><span className="font-semibold">{c.name}</span> <span className="text-sm text-muted">{c.phone}</span></span><Money paisa={c.balancePaisa} /></button></li>)}</ul>{q.data && !rows.length && <p className="text-muted">{t("No customer found.")}</p>}
      <Button variant="primary" onClick={() => { f.set("name")(/^\d+$/.test(text) ? "" : text); f.set("phone")(/^\d+$/.test(text) ? text : ""); setAdding(true); }}>{t("Add a customer")}</Button></div>}</Dialog>;
}

import { eq } from "drizzle-orm";
import type { z } from "zod";
import { addDays, daysBetween, fiscalYear } from "@shared/dates.ts";
import { allocate, lineCost, linePrice, refundFor } from "@shared/money.ts";
import type { quoteInput, returnInput, saleInput } from "@shared/schemas.ts";
import { AppError, notFound } from "../errors.ts";
import { customers, returnItems, returns, saleItems, salePayments, sales } from "../db/schema.ts";
import type { Actor, Store } from "../store.ts";
import { audit, clockProblem, getConfig, moveCash, moveStock, once } from "./common.ts";
import { customerBalance } from "./customers.ts";

interface Candidate { id: number; medicineId: number; batchNo: string; expiryDate: string; unitsPerPack: number; mrpPackPaisa: number; sellPackPaisa: number; qtyOnHand: number; costTotalPaisa: number; unitsReceived: number }
export interface QuotePart { batchId: number; batchNo: string; expiryDate: string; units: number; unitsPerPack: number; mrpPackPaisa: number; pricePackPaisa: number; grossPaisa: number }
export interface QuoteLine { medicineId: number; name: string; shelfLocation: string; unitsPerPack: number; prescriptionRequired: boolean; units: number; availableUnits: number; grossPaisa: number; parts: QuotePart[]; choices: { id: number; batchNo: string; expiryDate: string; qtyOnHand: number }[]; problem: "not_enough_stock" | "batch_expired" | "not_found" | null }
export interface Quote { lines: QuoteLine[]; grossPaisa: number; discountPaisa: number; roundingPaisa: number; totalPaisa: number; discountAllowed: boolean }

/** The one place that chooses batches and prices. The screen shows it, and saving runs it again. */
export function quote(s: Store, actor: Actor, input: z.output<typeof quoteInput>): Quote & { costs: Map<number, Candidate> } {
  const today = s.today(), used = new Map<number, number>(), costs = new Map<number, Candidate>();
  const lines = input.items.map((item): QuoteLine => {
    const m = s.get<{ brandName: string; strength: string; form: string; shelfLocation: string; unitsPerPack: number; prescriptionRequired: number; isActive: number }>(
      "select brand_name, strength, form, shelf_location, units_per_pack, prescription_required, is_active from medicines where id = ?", item.medicineId);
    const base = { medicineId: item.medicineId, name: m ? [m.brandName, m.strength, m.form].filter(Boolean).join(" ") : "", shelfLocation: m?.shelfLocation ?? "", unitsPerPack: m?.unitsPerPack ?? 1, prescriptionRequired: !!m?.prescriptionRequired, units: item.units };
    if (!m?.isActive) return { ...base, availableUnits: 0, grossPaisa: 0, parts: [], choices: [], problem: "not_found" };
    const all = s.all<Candidate>("select * from batches where medicine_id = ? and qty_on_hand > 0 and expiry_date >= ? order by expiry_date, id", item.medicineId, today);
    const from = item.batchId === null ? all : all.filter((b) => b.id === item.batchId);
    const choices = all.map(({ id, batchNo, expiryDate, qtyOnHand }) => ({ id, batchNo, expiryDate, qtyOnHand }));
    if (item.batchId !== null && from.length === 0) {
      const b = s.get<{ expiryDate: string }>("select expiry_date from batches where id = ? and medicine_id = ?", item.batchId, item.medicineId);
      return { ...base, availableUnits: 0, grossPaisa: 0, parts: [], choices, problem: b && b.expiryDate < today ? "batch_expired" : "not_enough_stock" };
    }
    let left = item.units, available = 0;
    const parts: QuotePart[] = [];
    for (const b of from) {
      const free = b.qtyOnHand - (used.get(b.id) ?? 0);
      available += free;
      const units = Math.min(left, free);
      if (units <= 0) continue;
      used.set(b.id, (used.get(b.id) ?? 0) + units); costs.set(b.id, b); left -= units;
      const price = Math.min(b.sellPackPaisa, b.mrpPackPaisa);
      parts.push({ batchId: b.id, batchNo: b.batchNo, expiryDate: b.expiryDate, units, unitsPerPack: b.unitsPerPack, mrpPackPaisa: b.mrpPackPaisa, pricePackPaisa: price, grossPaisa: linePrice(price, units, b.unitsPerPack) });
    }
    return { ...base, availableUnits: available, grossPaisa: parts.reduce((a, p) => a + p.grossPaisa, 0), parts, choices, problem: left > 0 ? "not_enough_stock" : null };
  });
  const cfg = getConfig(s);
  const gross = lines.reduce((a, l) => a + l.grossPaisa, 0), after = Math.max(0, gross - input.discountPaisa);
  const roundingPaisa = cfg.receipt.roundToRupee ? after % 100 : 0;
  return { lines, grossPaisa: gross, discountPaisa: input.discountPaisa, roundingPaisa, totalPaisa: after - roundingPaisa, costs,
    discountAllowed: input.discountPaisa <= gross && (actor.role === "owner" || input.discountPaisa * 100 <= gross * cfg.limits.staffDiscountPercent) };
}

export function saveSale(s: Store, actor: Actor, input: z.output<typeof saleInput>) {
  return once(s, "sales", input.idempotencyKey, input, (requestHash) => {
    const last = clockProblem(s);
    if (last) throw new AppError("clock_back", 409, { last });
    const q = quote(s, actor, input);
    q.lines.forEach((l, i) => {
      if (l.problem) throw new AppError(l.problem, 409, { name: l.name, available: l.availableUnits });
      const rx = input.items[i]!.prescription;
      if (l.prescriptionRequired && !rx) throw new AppError("prescription_needed", 409, { name: l.name });
      if (rx && rx.date > s.today()) throw new AppError("future_date");
    });
    if (input.discountPaisa > q.grossPaisa) throw new AppError("discount_too_big");
    if (!q.discountAllowed) throw new AppError("discount_limit", 403, { percent: getConfig(s).limits.staffDiscountPercent });
    if (q.totalPaisa !== input.expectedTotalPaisa) throw new AppError("total_changed");
    const paid = input.payments.reduce((a, p) => a + p.amountPaisa, 0), credit = q.totalPaisa - paid;
    if (credit < 0) throw new AppError("paid_too_much");
    if (credit > 0 && input.customerId === null) throw new AppError("customer_needed");
    if (input.customerId !== null && !s.db.select().from(customers).where(eq(customers.id, input.customerId)).get()?.isActive) throw notFound();

    const businessDate = s.today(), year = fiscalYear(businessDate);
    const billSeq = s.num("select coalesce(max(bill_seq), 0) + 1 from sales where fiscal_year = ?", year);
    const sale = s.db.insert(sales).values({ fiscalYear: year, billSeq, businessDate, customerId: input.customerId, grossPaisa: q.grossPaisa, discountPaisa: q.discountPaisa, roundingPaisa: q.roundingPaisa, totalPaisa: q.totalPaisa, creditPaisa: credit, idempotencyKey: input.idempotencyKey, requestHash, createdAt: s.nowIso(), createdBy: actor.id }).returning({ id: sales.id }).get();
    const parts = q.lines.flatMap((l, i) => l.parts.map((p) => ({ ...p, line: l, rx: input.items[i]!.prescription })));
    const less = allocate(q.discountPaisa + q.roundingPaisa, parts.map((p) => p.grossPaisa));
    parts.forEach((p, i) => {
      const b = q.costs.get(p.batchId)!;
      s.db.insert(saleItems).values({ saleId: sale.id, medicineId: p.line.medicineId, batchId: p.batchId, medicineName: p.line.name, qtyUnits: p.units, unitsPerPack: p.unitsPerPack, mrpPackPaisa: p.mrpPackPaisa, pricePackPaisa: p.pricePackPaisa, grossPaisa: p.grossPaisa, netPaisa: p.grossPaisa - less[i]!, costPaisa: lineCost(b.costTotalPaisa, p.units, b.unitsReceived), prescriber: p.line.prescriptionRequired ? p.rx!.prescriber : null, prescriptionDate: p.line.prescriptionRequired ? p.rx!.date : null }).run();
      moveStock(s, actor, { batchId: p.batchId, units: -p.units, type: "sale", refType: "sale", refId: sale.id });
    });
    for (const p of input.payments) {
      s.db.insert(salePayments).values({ saleId: sale.id, ...p }).run();
      moveCash(s, actor, { method: p.method, type: "sale", amountPaisa: p.amountPaisa, refId: sale.id });
    }
    return sale.id;
  });
}

export interface SaleHead { id: number; fiscalYear: string; billSeq: number; businessDate: string; createdAt: string; grossPaisa: number; discountPaisa: number; roundingPaisa: number; totalPaisa: number; creditPaisa: number; customerId: number | null; customerName: string | null; customerPhone: string | null; voidedAt: string | null; voidReason: string | null; userName: string; returnedPaisa: number }
const HEAD = `select x.id, x.fiscal_year, x.bill_seq, x.business_date, x.created_at, x.gross_paisa, x.discount_paisa, x.rounding_paisa, x.total_paisa, x.credit_paisa, x.customer_id, c.name customer_name, c.phone customer_phone,
  x.voided_at, x.void_reason, u.name user_name, coalesce((select sum(total_paisa) from returns where sale_id = x.id), 0) returned_paisa
  from sales x left join customers c on c.id = x.customer_id join users u on u.id = x.created_by`;
export interface SaleFilter { q?: string; from?: string | undefined; to?: string | undefined; pay?: string; status?: string; sort?: string; offset?: number; limit?: number }
const SALE_ORDER: Record<string, string> = { new: "x.id desc", old: "x.id", high: "x.total_paisa desc, x.id desc", low: "x.total_paisa, x.id desc" };
/** Bills that match every filter. Voided bills are listed but not added to the total. */
export function listSales(s: Store, f: SaleFilter = {}): { rows: SaleHead[]; count: number; totalPaisa: number } {
  const text = (f.q ?? "").trim(), no = /^(?:(\d{4}\/\d{2})-)?0*(\d+)$/.exec(text), where: string[] = [], p: (string | number)[] = [];
  const add = (sql: string, ...v: (string | number)[]) => { where.push(sql); p.push(...v); };
  if (no && (no[1] || no[2]!.length < 7)) { add("x.bill_seq = ?", Number(no[2])); if (no[1]) add("x.fiscal_year = ?", no[1]); }
  else if (text) { const like = `%${text.replace(/[\\%_]/g, "\\$&")}%`; add("(c.name like ? escape '\\' or c.phone like ? escape '\\')", like, like); }
  if (f.from) add("x.business_date >= ?", f.from); if (f.to) add("x.business_date <= ?", f.to);
  if (f.pay === "credit") add("x.credit_paisa > 0"); else if (f.pay) add("exists(select 1 from sale_payments where sale_id = x.id and method = ?)", f.pay);
  if (f.status === "voided") add("x.voided_at is not null"); else if (f.status === "returned") add("exists(select 1 from returns where sale_id = x.id)"); else if (f.status === "saved") add("x.voided_at is null");
  const cond = where.length ? "where " + where.join(" and ") : "", all = s.get<{ count: number; totalPaisa: number }>(`select count(*) count, coalesce(sum(iif(x.voided_at is null, x.total_paisa, 0)), 0) total_paisa from sales x left join customers c on c.id = x.customer_id ${cond}`, ...p)!;
  return { rows: s.all(`${HEAD} ${cond} order by ${SALE_ORDER[f.sort ?? ""] ?? SALE_ORDER.new} limit ? offset ?`, ...p, f.limit ?? 50, f.offset ?? 0), ...all };
}
export function saleDetails(s: Store, id: number, showCost = false) {
  const sale = s.get<SaleHead>(`${HEAD} where x.id = ?`, id);
  if (!sale) throw notFound();
  const items = s.all<{ id: number; netPaisa: number; qtyUnits: number; returnedUnits: number }>(`select i.id, i.medicine_name, i.qty_units, i.units_per_pack, i.mrp_pack_paisa, i.price_pack_paisa, i.gross_paisa, i.net_paisa, b.batch_no, b.expiry_date, i.prescriber, i.prescription_date
    ${showCost ? ", i.cost_paisa" : ""}, coalesce((select sum(qty_units) from return_items where sale_item_id = i.id), 0) returned_units
    from sale_items i join batches b on b.id = i.batch_id where i.sale_id = ? order by i.id`, id);
  const payments = s.all("select method, amount_paisa from sale_payments where sale_id = ? order by id", id);
  const refunds = s.all(`select r.id, r.created_at, r.reason, r.total_paisa, r.refund_udharo_paisa, r.refund_paid_paisa, r.refund_method, u.name user_name from returns r join users u on u.id = r.created_by where r.sale_id = ? order by r.id`, id);
  const cfg = getConfig(s);
  return { sale, items, payments, returns: refunds, balancePaisa: sale.customerId ? customerBalance(s, sale.customerId) : null, returnUntil: addDays(sale.businessDate, cfg.limits.returnDays), today: s.today() };
}

export function voidSale(s: Store, actor: Actor, id: number, reason: string) {
  s.tx(() => {
    const sale = s.db.select().from(sales).where(eq(sales.id, id)).get();
    if (!sale) throw notFound();
    if (sale.voidedAt) throw new AppError("already_voided");
    if (s.num("select count(*) from returns where sale_id = ?", id)) throw new AppError("has_returns");
    for (const i of s.all<{ batchId: number; qtyUnits: number }>("select batch_id, qty_units from sale_items where sale_id = ?", id))
      moveStock(s, actor, { batchId: i.batchId, units: i.qtyUnits, type: "sale_void", refType: "sale", refId: id, reason });
    for (const p of s.all<{ method: "cash"; amountPaisa: number }>("select method, amount_paisa from sale_payments where sale_id = ?", id))
      moveCash(s, actor, { method: p.method, type: "sale_void", amountPaisa: -p.amountPaisa, refId: id });
    s.db.update(sales).set({ voidedAt: s.nowIso(), voidedBy: actor.id, voidReason: reason }).where(eq(sales.id, id)).run();
    audit(s, actor, "sale.void", "sales", id, { totalPaisa: sale.totalPaisa, creditPaisa: sale.creditPaisa }, { reason });
  });
}

export function saveReturn(s: Store, actor: Actor, saleId: number, input: z.output<typeof returnInput>) {
  return once(s, "returns", input.idempotencyKey, { saleId, ...input }, (requestHash) => {
    const sale = s.db.select().from(sales).where(eq(sales.id, saleId)).get();
    if (!sale) throw notFound();
    if (sale.voidedAt) throw new AppError("already_voided");
    const days = getConfig(s).limits.returnDays;
    if (actor.role !== "owner" && daysBetween(sale.businessDate, s.today()) > days) throw new AppError("return_too_late", 403, { days });
    // One bill line may be split into a sellable part and a damaged part, so running totals matter.
    const done = new Map<number, { units: number; refund: number; cost: number }>();
    const list = input.items.map((i) => {
      const item = s.db.select().from(saleItems).where(eq(saleItems.id, i.saleItemId)).get();
      if (!item || item.saleId !== saleId) throw notFound();
      const d = done.get(item.id) ?? s.get<{ units: number; refund: number; cost: number }>("select coalesce(sum(qty_units), 0) units, coalesce(sum(refund_paisa), 0) refund, coalesce(sum(cost_paisa), 0) cost from return_items where sale_item_id = ?", item.id)!;
      const units = d.units + i.units;
      if (units > item.qtyUnits) throw new AppError("return_too_many", 409, { name: item.medicineName, left: item.qtyUnits - d.units });
      const refund = refundFor(item.netPaisa, item.qtyUnits, units, d.refund), cost = refundFor(item.costPaisa, item.qtyUnits, units, d.cost);
      done.set(item.id, { units, refund: d.refund + refund, cost: d.cost + cost });
      return { ...i, batchId: item.batchId, refund, cost };
    });
    const total = list.reduce((a, i) => a + i.refund, 0);
    const already = s.num("select coalesce(sum(refund_udharo_paisa), 0) from returns where sale_id = ?", saleId);
    // First reduce what the customer still owes for this bill, then pay back the rest.
    const udharo = sale.customerId ? Math.max(0, Math.min(total, sale.creditPaisa - already, customerBalance(s, sale.customerId))) : 0;
    const r = s.db.insert(returns).values({ saleId, reason: input.reason, totalPaisa: total, refundUdharoPaisa: udharo, refundPaidPaisa: total - udharo, refundMethod: input.refundMethod, businessDate: s.today(), idempotencyKey: input.idempotencyKey, requestHash, createdAt: s.nowIso(), createdBy: actor.id }).returning({ id: returns.id }).get();
    for (const i of list) {
      s.db.insert(returnItems).values({ returnId: r.id, saleItemId: i.saleItemId, qtyUnits: i.units, refundPaisa: i.refund, costPaisa: i.cost, condition: i.condition }).run();
      moveStock(s, actor, { batchId: i.batchId, units: i.units, type: "return_in", refType: "return", refId: r.id, reason: input.reason });
      if (i.condition === "damaged") moveStock(s, actor, { batchId: i.batchId, units: -i.units, type: "damaged_out", refType: "return", refId: r.id, reason: input.reason });
    }
    moveCash(s, actor, { method: input.refundMethod, type: "return", amountPaisa: -(total - udharo), refId: r.id });
    audit(s, actor, "sale.return", "returns", r.id, undefined, { saleId, totalPaisa: total, reason: input.reason });
    return r.id;
  });
}

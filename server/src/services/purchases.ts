import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { allocate } from "@shared/money.ts";
import type { purchaseInput, supplierInput, supplierPaymentInput, supplierReturnInput } from "@shared/schemas.ts";
import { AppError, notFound } from "../errors.ts";
import { batches, medicines, purchaseItems, purchases, supplierPayments, supplierReturnItems, supplierReturns, suppliers } from "../db/schema.ts";
import type { Actor, Store } from "../store.ts";
import { audit, moveCash, moveStock, once, uniqueField } from "./common.ts";

const DUE = `(p.opening_due_paisa + coalesce((select sum(total_paisa) from purchases where supplier_id = p.id and voided_at is null), 0)
  - coalesce((select sum(amount_paisa) from supplier_payments where supplier_id = p.id and voided_at is null), 0)
  - coalesce((select sum(credit_paisa) from supplier_returns where supplier_id = p.id), 0))`;
export const listSuppliers = (s: Store, showDue: boolean) =>
  s.all(`select p.id, p.name, p.phone, p.address, p.pan, p.is_active ${showDue ? `, p.opening_due_paisa, ${DUE} due_paisa` : ""} from suppliers p order by p.is_active desc, p.name collate nocase`);
type SupplierInput = z.output<typeof supplierInput>;
export const createSupplier = (s: Store, actor: Actor, input: SupplierInput) => uniqueField(() => s.tx(() => {
  const r = s.db.insert(suppliers).values({ ...input, createdAt: s.nowIso() }).returning({ id: suppliers.id }).get();
  audit(s, actor, "supplier.create", "suppliers", r.id, undefined, input); return r;
}), "name");
export const editSupplier = (s: Store, actor: Actor, id: number, input: SupplierInput) => uniqueField(() => s.tx(() => {
  const old = s.db.select().from(suppliers).where(eq(suppliers.id, id)).get(); if (!old) throw notFound();
  s.db.update(suppliers).set(input).where(eq(suppliers.id, id)).run(); audit(s, actor, "supplier.change", "suppliers", id, old, input);
}), "name");
export function setSupplierOpening(s: Store, actor: Actor, id: number, amountPaisa: number) {
  s.tx(() => {
    const old = s.db.select().from(suppliers).where(eq(suppliers.id, id)).get(); if (!old) throw notFound();
    s.db.update(suppliers).set({ openingDuePaisa: amountPaisa }).where(eq(suppliers.id, id)).run();
    audit(s, actor, "supplier.opening", "suppliers", id, { amountPaisa: old.openingDuePaisa }, { amountPaisa });
  });
}

type PurchaseData = z.output<typeof purchaseInput>;
export function savePurchase(s: Store, actor: Actor, input: PurchaseData) {
  const { confirmDuplicate, ...content } = input;
  return once(s, "purchases", input.idempotencyKey, content, (requestHash) => {
    const supplier = s.db.select().from(suppliers).where(eq(suppliers.id, input.supplierId)).get();
    if (!supplier) throw new AppError("not_found", 404, {}, { supplierId: "required" });
    if (input.billDate > s.today()) throw new AppError("future_date", 409, {}, { billDate: "future_date" });
    if (!confirmDuplicate && s.num("select count(*) from purchases where supplier_id = ? and lower(supplier_bill_no) = lower(?) and voided_at is null", supplier.id, input.supplierBillNo))
      throw new AppError("duplicate_bill", 409, {}, { supplierBillNo: "duplicate_bill" });
    input.items.forEach((i, n) => { if (i.expiry < s.today()) throw new AppError("batch_expired", 409, { batch: i.batchNo }, { [`items.${n}.expiry`]: "batch_expired_field" }); });
    const lineTotals = input.items.map((i) => i.packs * i.ratePackPaisa);
    const goods = lineTotals.reduce((a, b) => a + b, 0);
    if (input.discountPaisa > goods) throw new AppError("discount_too_big", 409, {}, { discountPaisa: "discount_too_big" });
    const total = goods - input.discountPaisa + input.otherChargesPaisa;
    if (total !== input.expectedTotalPaisa) throw new AppError("total_changed");
    if (input.paidPaisa > total) throw new AppError("paid_too_much", 409, {}, { paidPaisa: "paid_too_much" });
    // Discount and charges are shared by value, so each batch carries its real cost.
    const less = allocate(input.discountPaisa, lineTotals), more = allocate(input.otherChargesPaisa, lineTotals);
    const now = s.nowIso();
    const p = s.db.insert(purchases).values({ supplierId: supplier.id, supplierBillNo: input.supplierBillNo, billDate: input.billDate, discountPaisa: input.discountPaisa, otherChargesPaisa: input.otherChargesPaisa, totalPaisa: total, idempotencyKey: input.idempotencyKey, requestHash, createdAt: now, createdBy: actor.id }).returning({ id: purchases.id }).get();
    input.items.forEach((i, n) => {
      const m = s.db.select().from(medicines).where(eq(medicines.id, i.medicineId)).get();
      if (!m) throw notFound();
      const paidUnits = i.packs * m.unitsPerPack, freeUnits = i.freePacks * m.unitsPerPack;
      const item = s.db.insert(purchaseItems).values({ purchaseId: p.id, medicineId: m.id, paidUnits, freeUnits, ratePackPaisa: i.ratePackPaisa, lineTotalPaisa: lineTotals[n]! }).returning({ id: purchaseItems.id }).get();
      const b = s.db.insert(batches).values({ medicineId: m.id, supplierId: supplier.id, purchaseItemId: item.id, batchNo: i.batchNo, expiryDate: i.expiry, unitsPerPack: m.unitsPerPack, mrpPackPaisa: i.mrpPackPaisa, sellPackPaisa: i.mrpPackPaisa, unitsReceived: paidUnits + freeUnits, costTotalPaisa: lineTotals[n]! - less[n]! + more[n]!, createdAt: now }).returning({ id: batches.id }).get();
      moveStock(s, actor, { batchId: b.id, units: paidUnits + freeUnits, type: "purchase", refType: "purchase", refId: p.id });
    });
    if (input.paidPaisa > 0) insertPayment(s, actor, { supplierId: supplier.id, purchaseId: p.id, amountPaisa: input.paidPaisa, method: input.payMethod, fromDrawer: input.fromDrawer, note: "", idempotencyKey: "purchase:" + input.idempotencyKey, requestHash });
    return p.id;
  });
}
type Pay = { supplierId: number; purchaseId: number | null; amountPaisa: number; method: "cash" | "esewa" | "khalti" | "bank"; fromDrawer: boolean; note: string; idempotencyKey: string; requestHash: string };
function insertPayment(s: Store, actor: Actor, p: Pay): number {
  const r = s.db.insert(supplierPayments).values({ ...p, createdAt: s.nowIso(), createdBy: actor.id }).returning({ id: supplierPayments.id }).get();
  if (p.fromDrawer && p.method !== "bank") moveCash(s, actor, { method: p.method, type: "supplier_payment", amountPaisa: -p.amountPaisa, refId: r.id });
  return r.id;
}
export function paySupplier(s: Store, actor: Actor, supplierId: number, input: z.output<typeof supplierPaymentInput>) {
  return once(s, "supplier_payments", input.idempotencyKey, { supplierId, ...input }, (requestHash) => {
    if (!s.db.select().from(suppliers).where(eq(suppliers.id, supplierId)).get()) throw notFound();
    return insertPayment(s, actor, { ...input, supplierId, purchaseId: null, requestHash });
  });
}
function voidPaymentRow(s: Store, actor: Actor, id: number, reason: string) {
  const p = s.db.select().from(supplierPayments).where(eq(supplierPayments.id, id)).get();
  if (!p) throw notFound();
  if (p.voidedAt) throw new AppError("already_voided");
  s.db.update(supplierPayments).set({ voidedAt: s.nowIso(), voidedBy: actor.id, voidReason: reason }).where(eq(supplierPayments.id, id)).run();
  if (p.fromDrawer && p.method !== "bank") moveCash(s, actor, { method: p.method as "cash", type: "supplier_payment_void", amountPaisa: p.amountPaisa, refId: id });
  audit(s, actor, "supplier_payment.void", "supplier_payments", id, { amountPaisa: p.amountPaisa }, { reason });
}
export const voidSupplierPayment = (s: Store, actor: Actor, id: number, reason: string) => s.tx(() => voidPaymentRow(s, actor, id, reason));

export function voidPurchase(s: Store, actor: Actor, id: number, reason: string) {
  s.tx(() => {
    const p = s.db.select().from(purchases).where(eq(purchases.id, id)).get();
    if (!p) throw notFound();
    if (p.voidedAt) throw new AppError("already_voided");
    const list = s.all<{ id: number; qtyOnHand: number; unitsReceived: number; moves: number }>(`select b.id, b.qty_on_hand, b.units_received, (select count(*) from stock_movements where batch_id = b.id) moves
      from batches b join purchase_items i on i.id = b.purchase_item_id where i.purchase_id = ?`, id);
    if (list.some((b) => b.moves !== 1)) throw new AppError("purchase_used");
    for (const b of list) moveStock(s, actor, { batchId: b.id, units: -b.unitsReceived, type: "purchase_void", refType: "purchase", refId: id, reason });
    s.db.update(purchases).set({ voidedAt: s.nowIso(), voidedBy: actor.id, voidReason: reason }).where(eq(purchases.id, id)).run();
    for (const x of s.all<{ id: number }>("select id from supplier_payments where purchase_id = ? and voided_at is null", id)) voidPaymentRow(s, actor, x.id, reason);
    audit(s, actor, "purchase.void", "purchases", id, { totalPaisa: p.totalPaisa }, { reason });
  });
}

export interface PurchaseFilter { q?: string; from?: string | undefined; to?: string | undefined; supplier?: number; status?: string; sort?: string; offset?: number; limit?: number }
export function listPurchases(s: Store, showCost: boolean, f: PurchaseFilter = {}): { rows: Record<string, string | number | null>[]; count: number } {
  const where: string[] = [], p: (string | number)[] = [], add = (sql: string, ...v: (string | number)[]) => { where.push(sql); p.push(...v); }, text = (f.q ?? "").trim();
  if (text) { const like = `%${text.replace(/[\\%_]/g, "\\$&")}%`; add("(p.supplier_bill_no like ? escape '\\' or x.name like ? escape '\\')", like, like); }
  if (f.from) add("p.bill_date >= ?", f.from); if (f.to) add("p.bill_date <= ?", f.to); if (f.supplier) add("p.supplier_id = ?", f.supplier);
  if (f.status === "voided") add("p.voided_at is not null"); else if (f.status === "saved") add("p.voided_at is null");
  // Sorting by cost would show staff which purchase cost more.
  const order = ({ old: "p.bill_date, p.id", ...(showCost ? { high: "p.total_paisa desc, p.id desc", low: "p.total_paisa, p.id desc" } : {}) } as Record<string, string>)[f.sort ?? ""] ?? "p.bill_date desc, p.id desc";
  const from = `from purchases p join suppliers x on x.id = p.supplier_id join users u on u.id = p.created_by ${where.length ? "where " + where.join(" and ") : ""}`;
  return { count: s.num(`select count(*) ${from}`, ...p), rows: s.all(`select p.id, p.supplier_bill_no, p.bill_date, p.voided_at, x.name supplier_name, u.name user_name,
    (select count(*) from purchase_items where purchase_id = p.id) items ${showCost ? ", p.total_paisa, coalesce((select sum(amount_paisa) from supplier_payments where purchase_id = p.id and voided_at is null), 0) paid_paisa" : ""}
    ${from} order by ${order} limit ? offset ?`, ...p, f.limit ?? 50, f.offset ?? 0) };
}
export function purchaseDetails(s: Store, id: number, showCost: boolean) {
  const purchase = s.get(`select p.id, p.supplier_id, p.supplier_bill_no, p.bill_date, p.created_at, p.voided_at, p.void_reason, x.name supplier_name, u.name user_name
    ${showCost ? ", p.discount_paisa, p.other_charges_paisa, p.total_paisa, coalesce((select sum(amount_paisa) from supplier_payments where purchase_id = p.id and voided_at is null), 0) paid_paisa" : ""}
    from purchases p join suppliers x on x.id = p.supplier_id join users u on u.id = p.created_by where p.id = ?`, id);
  if (!purchase) throw notFound();
  const items = s.all(`select i.id, i.medicine_id, m.brand_name, m.strength, m.form, b.batch_no, b.expiry_date, b.units_per_pack, b.mrp_pack_paisa, i.paid_units, i.free_units ${showCost ? ", i.rate_pack_paisa, i.line_total_paisa" : ""}
    from purchase_items i join medicines m on m.id = i.medicine_id join batches b on b.purchase_item_id = i.id where i.purchase_id = ? order by i.id`, id);
  return { purchase, items };
}
export function supplierAccount(s: Store, id: number) {
  const supplier = s.get(`select p.id, p.name, p.phone, p.address, p.pan, p.is_active, p.opening_due_paisa, ${DUE} due_paisa from suppliers p where p.id = ?`, id);
  if (!supplier) throw notFound();
  const entries = s.all(`select * from (
      select 'purchase' kind, id, created_at, supplier_bill_no label, total_paisa amount_paisa, voided_at from purchases where supplier_id = ?
      union all select 'payment', id, created_at, method, -amount_paisa, voided_at from supplier_payments where supplier_id = ?
      union all select 'return', id, created_at, reason, -credit_paisa, null from supplier_returns where supplier_id = ?) order by created_at desc, id desc limit 300`, id, id, id);
  return { supplier, entries };
}
export function returnToSupplier(s: Store, actor: Actor, input: z.output<typeof supplierReturnInput>) {
  return once(s, "supplier_returns", input.idempotencyKey, input, (requestHash) => {
    const credit = input.items.reduce((a, i) => a + i.creditPaisa, 0);
    const r = s.db.insert(supplierReturns).values({ supplierId: input.supplierId, creditPaisa: credit, reason: input.reason, idempotencyKey: input.idempotencyKey, requestHash, createdAt: s.nowIso(), createdBy: actor.id }).returning({ id: supplierReturns.id }).get();
    for (const i of input.items) {
      const b = s.db.select().from(batches).where(and(eq(batches.id, i.batchId), eq(batches.supplierId, input.supplierId))).get();
      if (!b) throw new AppError("wrong_supplier");
      s.db.insert(supplierReturnItems).values({ supplierReturnId: r.id, batchId: b.id, qtyUnits: i.units, creditPaisa: i.creditPaisa }).run();
      moveStock(s, actor, { batchId: b.id, units: -i.units, type: "supplier_return", refType: "supplier_return", refId: r.id, reason: input.reason });
    }
    audit(s, actor, "supplier.return", "supplier_returns", r.id, undefined, { supplierId: input.supplierId, creditPaisa: credit, reason: input.reason });
    return r.id;
  });
}

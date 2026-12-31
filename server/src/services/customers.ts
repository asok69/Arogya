import { eq } from "drizzle-orm";
import type { z } from "zod";
import type { cashInput, closingInput, customerInput, customerPaymentInput } from "@shared/schemas.ts";
import { addDays } from "@shared/dates.ts";
import { AppError, notFound } from "../errors.ts";
import { cashMovements, customerPayments, customers, dailyClosings } from "../db/schema.ts";
import type { Actor, Store } from "../store.ts";
import { audit, moveCash, once } from "./common.ts";

export const BALANCE = `(c.opening_balance_paisa + coalesce((select sum(credit_paisa) from sales where customer_id = c.id and voided_at is null), 0)
  - coalesce((select sum(amount_paisa) from customer_payments where customer_id = c.id and voided_at is null), 0)
  - coalesce((select sum(r.refund_udharo_paisa) from returns r join sales x on x.id = r.sale_id where x.customer_id = c.id), 0))`;
export const customerBalance = (s: Store, id: number) => s.num(`select ${BALANCE} from customers c where c.id = ?`, id);

const CUSTOMER_ORDER: Record<string, string> = { high: "balance_paisa desc, name collate nocase", low: "balance_paisa, name collate nocase", name: "name collate nocase", old: "last_payment is not null, last_payment, balance_paisa desc" };
export function listCustomers(s: Store, q: string, show = "", sort = "", limit = 1000) {
  const like = `%${q.trim().replace(/[\\%_]/g, "\\$&")}%`, only = ({ owes: "where balance_paisa > 0", clear: "where balance_paisa <= 0" } as Record<string, string>)[show] ?? "";
  return s.all(`select * from (select c.id, c.name, c.phone, c.address, c.is_active, ${BALANCE} balance_paisa, (select max(business_date) from customer_payments where customer_id = c.id and voided_at is null) last_payment from customers c where c.name like ? escape '\\' or c.phone like ? escape '\\') ${only}
    order by ${CUSTOMER_ORDER[sort] ?? CUSTOMER_ORDER.high} limit ?`, like, like, limit);
}
/** What customers owe the shop. A customer the shop owes, and money owed to suppliers, are not taken off. */
export const CREDIT_TOTAL = `select coalesce(sum(b), 0) from (select ${BALANCE} b from customers c) where b > 0`;
export const creditSummary = (s: Store) => ({
  totalPaisa: s.num(CREDIT_TOTAL), customers: s.num(`select count(*) from (select ${BALANCE} b from customers c) where b > 0`),
  receivedPaisa: s.num("select coalesce(sum(amount_paisa), 0) from customer_payments where voided_at is null and business_date > ?", addDays(s.today(), -30)),
});
type CustomerInput = z.output<typeof customerInput>;
export const createCustomer = (s: Store, actor: Actor, input: CustomerInput) => s.tx(() => {
  const c = s.db.insert(customers).values({ ...input, createdAt: s.nowIso() }).returning({ id: customers.id }).get();
  audit(s, actor, "customer.create", "customers", c.id); return c;
});
export const editCustomer = (s: Store, actor: Actor, id: number, input: CustomerInput) => s.tx(() => {
  if (!s.db.update(customers).set(input).where(eq(customers.id, id)).run().changes) throw notFound();
  audit(s, actor, "customer.change", "customers", id);
});
export const setCustomerOpening = (s: Store, actor: Actor, id: number, amountPaisa: number) => s.tx(() => {
  const old = s.db.select().from(customers).where(eq(customers.id, id)).get(); if (!old) throw notFound();
  s.db.update(customers).set({ openingBalancePaisa: amountPaisa }).where(eq(customers.id, id)).run();
  audit(s, actor, "customer.opening", "customers", id, { amountPaisa: old.openingBalancePaisa }, { amountPaisa });
});
export function customerStatement(s: Store, id: number) {
  const customer = s.get<{ openingBalancePaisa: number }>(`select c.id, c.name, c.phone, c.address, c.is_active, c.opening_balance_paisa, ${BALANCE} balance_paisa from customers c where c.id = ?`, id);
  if (!customer) throw notFound();
  const entries = s.all<{ amountPaisa: number; voidedAt: string | null }>(`select * from (
      select 'sale' kind, id ref_id, id sale_id, created_at, fiscal_year || '-' || printf('%06d', bill_seq) label, total_paisa, credit_paisa amount_paisa, voided_at from sales where customer_id = @id
      union all select 'payment', id, null, created_at, method, amount_paisa, -amount_paisa, voided_at from customer_payments where customer_id = @id
      union all select 'return', r.id, r.sale_id, r.created_at, r.reason, r.total_paisa, -r.refund_udharo_paisa, null from returns r join sales x on x.id = r.sale_id where x.customer_id = @id) order by created_at, ref_id`.replaceAll("@id", String(Number(id))));
  let balance = customer.openingBalancePaisa;
  return { customer, entries: entries.map((e) => ({ ...e, balancePaisa: (balance += e.voidedAt ? 0 : e.amountPaisa) })).reverse() };
}
export function takePayment(s: Store, actor: Actor, customerId: number, input: z.output<typeof customerPaymentInput>) {
  return once(s, "customer_payments", input.idempotencyKey, { customerId, ...input }, (requestHash) => {
    if (!s.db.select().from(customers).where(eq(customers.id, customerId)).get()) throw notFound();
    const due = customerBalance(s, customerId);
    if (input.amountPaisa > due) throw new AppError("more_than_due", 409, {}, { amountPaisa: "more_than_due" });
    const p = s.db.insert(customerPayments).values({ ...input, customerId, requestHash, businessDate: s.today(), createdAt: s.nowIso(), createdBy: actor.id }).returning({ id: customerPayments.id }).get();
    moveCash(s, actor, { method: input.method, type: "customer_payment", amountPaisa: input.amountPaisa, refId: p.id });
    return p.id;
  });
}
export function voidCustomerPayment(s: Store, actor: Actor, id: number, reason: string) {
  s.tx(() => {
    const p = s.db.select().from(customerPayments).where(eq(customerPayments.id, id)).get();
    if (!p) throw notFound();
    if (p.voidedAt) throw new AppError("already_voided");
    s.db.update(customerPayments).set({ voidedAt: s.nowIso(), voidedBy: actor.id, voidReason: reason }).where(eq(customerPayments.id, id)).run();
    moveCash(s, actor, { method: p.method as "cash", type: "customer_payment_void", amountPaisa: -p.amountPaisa, refId: id });
    audit(s, actor, "customer_payment.void", "customer_payments", id, { amountPaisa: p.amountPaisa }, { reason });
  });
}

// --- Cash drawer and daily closing ---
export function drawer(s: Store) {
  const last = s.get<{ countedCashPaisa: number; createdAt: string }>("select counted_cash_paisa, created_at from daily_closings order by id desc limit 1");
  const lines = s.all<{ method: string; type: string; amountPaisa: number; count: number }>("select method, type, sum(amount_paisa) amount_paisa, count(*) count from cash_movements where closing_id is null group by method, type order by method, type");
  const sum = (m: string) => lines.filter((l) => l.method === m).reduce((a, l) => a + l.amountPaisa, 0);
  const openingCashPaisa = last?.countedCashPaisa ?? 0;
  return { lastClosedAt: last?.createdAt ?? null, openingCashPaisa, expectedCashPaisa: openingCashPaisa + sum("cash"), esewaPaisa: sum("esewa"), khaltiPaisa: sum("khalti"), lines };
}
export function closeDay(s: Store, actor: Actor, input: z.output<typeof closingInput>) {
  return s.tx(() => {
    const d = drawer(s);
    if (d.expectedCashPaisa !== input.expectedCashPaisa) throw new AppError("total_changed");
    if (d.expectedCashPaisa !== input.countedCashPaisa && !input.note) throw new AppError("note_needed", 409, {}, { note: "note_needed" });
    const c = s.db.insert(dailyClosings).values({ businessDate: s.today(), openingCashPaisa: d.openingCashPaisa, expectedCashPaisa: d.expectedCashPaisa, countedCashPaisa: input.countedCashPaisa, esewaPaisa: d.esewaPaisa, khaltiPaisa: d.khaltiPaisa, note: input.note, createdAt: s.nowIso(), createdBy: actor.id }).returning({ id: dailyClosings.id }).get();
    s.sqlite.prepare("update cash_movements set closing_id = ? where closing_id is null").run(c.id);
    return c;
  });
}
export const listClosings = (s: Store) => s.all("select d.*, u.name user_name from daily_closings d join users u on u.id = d.created_by order by d.id desc limit 31");
export function recordCash(s: Store, actor: Actor, input: z.output<typeof cashInput>) {
  s.tx(() => {
    if (s.num("select count(*) from cash_movements where idempotency_key = ?", input.idempotencyKey)) return;
    const amountPaisa = input.direction === "in" ? input.amountPaisa : -input.amountPaisa;
    s.db.insert(cashMovements).values({ method: "cash", type: "manual", amountPaisa, reason: input.reason, idempotencyKey: input.idempotencyKey, createdAt: s.nowIso(), createdBy: actor.id }).run();
    audit(s, actor, "cash.manual", "cash_movements", null, undefined, { amountPaisa, reason: input.reason });
  });
}
export const manualCash = (s: Store) => s.all("select c.id, c.amount_paisa, c.reason, c.created_at, u.name user_name from cash_movements c join users u on u.id = c.created_by where c.type = 'manual' and c.closing_id is null order by c.id desc limit 50");

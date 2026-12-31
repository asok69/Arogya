import { addDays } from "@shared/dates.ts";
import { AppError } from "../errors.ts";
import type { Store } from "../store.ts";
import { clockProblem, getConfig, readSetting } from "./common.ts";
import { BALANCE, CREDIT_TOTAL, listCustomers } from "./customers.ts";
import { expiryList, listMedicines, reorderList } from "./stock.ts";
import { listPurchases, listSuppliers } from "./purchases.ts";
import { listSales } from "./sales.ts";

export type ColumnType = "text" | "date" | "money" | "number";
export interface Report { name: string; ranged: boolean; columns: { key: string; label: string; type: ColumnType }[]; rows: Record<string, string | number | null>[]; totals: Record<string, number> }
type Row = Report["rows"][number];
const col = (key: string, label: string, type: ColumnType = "text") => ({ key, label, type });

const REPORTS: Record<string, { ranged: boolean; columns: Report["columns"]; rows: (s: Store, from: string, to: string) => Row[]; noTotal?: string[] }> = {
  sales: {
    ranged: true,
    columns: [col("day", "Date", "date"), col("bills", "Bills", "number"), col("total", "Sales", "money"), col("cash", "Cash", "money"), col("esewa", "eSewa", "money"), col("khalti", "Khalti", "money"), col("credit", "Credit (Udharo)", "money"), col("returned", "Returns", "money"), col("net", "Net sales", "money")],
    rows: (s, from, to) => s.all(`with d as (select business_date day from sales where voided_at is null union select business_date from returns),
      x as (select business_date day, count(*) bills, sum(total_paisa) total, sum(credit_paisa) credit from sales where voided_at is null group by 1),
      p as (select x.business_date day, sum(iif(p.method = 'cash', p.amount_paisa, 0)) cash, sum(iif(p.method = 'esewa', p.amount_paisa, 0)) esewa, sum(iif(p.method = 'khalti', p.amount_paisa, 0)) khalti from sale_payments p join sales x on x.id = p.sale_id where x.voided_at is null group by 1),
      r as (select business_date day, sum(total_paisa) returned from returns group by 1)
      select d.day, coalesce(bills, 0) bills, coalesce(total, 0) total, coalesce(cash, 0) cash, coalesce(esewa, 0) esewa, coalesce(khalti, 0) khalti, coalesce(credit, 0) credit, coalesce(returned, 0) returned, coalesce(total, 0) - coalesce(returned, 0) net
      from d left join x on x.day = d.day left join p on p.day = d.day left join r on r.day = d.day where d.day between ? and ? order by d.day desc`, from, to),
  },
  profit: {
    ranged: true,
    columns: [col("medicine", "Medicine"), col("units", "Units sold", "number"), col("sales", "Net sales", "money"), col("cost", "Cost", "money"), col("profit", "Profit", "money")],
    // A damaged return keeps its cost, because the shop cannot sell it again.
    rows: (s, from, to) => s.all(`select medicine, sum(units) units, sum(net) sales, sum(cost) cost, sum(net) - sum(cost) profit from (
      select i.medicine_id mid, i.medicine_name medicine, i.qty_units units, i.net_paisa net, i.cost_paisa cost from sale_items i join sales x on x.id = i.sale_id where x.voided_at is null and x.business_date between ? and ?
      union all select i.medicine_id, i.medicine_name, -ri.qty_units, -ri.refund_paisa, iif(ri.condition = 'sellable', -ri.cost_paisa, 0) from return_items ri join returns r on r.id = ri.return_id join sale_items i on i.id = ri.sale_item_id where r.business_date between ? and ?)
      group by mid order by profit desc`, from, to, from, to),
  },
  losses: {
    ranged: true,
    columns: [col("day", "Date", "date"), col("medicine", "Medicine"), col("batch", "Batch"), col("type", "Type"), col("units", "Units", "number"), col("cost", "Cost", "money"), col("reason", "Reason")],
    rows: (s, from, to) => s.all(`select date(v.created_at, '+5 hours', '+45 minutes') day, m.brand_name || ' ' || m.strength medicine, b.batch_no batch, v.type, v.qty_units units,
      cast(round(b.cost_total_paisa * 1.0 * v.qty_units / b.units_received) as integer) cost, v.reason from stock_movements v join batches b on b.id = v.batch_id join medicines m on m.id = b.medicine_id
      where v.type in ('disposal', 'damaged_out', 'adjustment') and day between ? and ? order by v.id desc`, from, to),
  },
  "stock-value": {
    ranged: false,
    columns: [col("medicine", "Medicine"), col("units", "Units", "number"), col("expired", "Expired units", "number"), col("cost", "Value at cost", "money"), col("mrp", "Value at MRP", "money")],
    rows: (s) => s.all(`select m.brand_name || ' ' || m.strength medicine, sum(b.qty_on_hand) units, sum(iif(b.expiry_date < ?, b.qty_on_hand, 0)) expired,
      sum(cast(round(b.cost_total_paisa * 1.0 * b.qty_on_hand / b.units_received) as integer)) cost, sum(b.mrp_pack_paisa * b.qty_on_hand / b.units_per_pack) mrp
      from batches b join medicines m on m.id = b.medicine_id where b.qty_on_hand > 0 group by m.id order by cost desc`, s.today()),
  },
  expiry: {
    ranged: false,
    columns: [col("supplier", "Supplier"), col("medicine", "Medicine"), col("batch", "Batch"), col("expiry", "Expiry", "date"), col("units", "Units", "number"), col("cost", "Value at cost", "money")],
    rows: (s) => expiryList(s, true).map((r) => ({ supplier: r.supplierName ?? "", medicine: `${r.brandName} ${r.strength}`, batch: r.batchNo, expiry: r.expiryDate, units: r.qtyOnHand, cost: r.costPaisa! })),
  },
  dues: {
    ranged: false,
    columns: [col("name", "Supplier"), col("phone", "Phone"), col("due", "Amount due", "money")],
    rows: (s) => (listSuppliers(s, true) as { name: string; phone: string; duePaisa: number }[]).filter((x) => x.duePaisa !== 0).sort((a, b) => b.duePaisa - a.duePaisa).map((x) => ({ name: x.name, phone: x.phone, due: x.duePaisa })),
  },
  udharo: {
    ranged: false,
    columns: [col("name", "Customer"), col("phone", "Phone"), col("balance", "Balance", "money"), col("lastPayment", "Last payment", "date")],
    rows: (s) => s.all(`select * from (select c.name, c.phone, ${BALANCE} balance, (select max(business_date) from customer_payments where customer_id = c.id and voided_at is null) last_payment from customers c) where balance > 0 order by balance desc`),
  },
  closings: {
    ranged: true,
    columns: [col("day", "Date", "date"), col("expected", "Expected cash", "money"), col("counted", "Counted cash", "money"), col("difference", "Difference", "money"), col("esewa", "eSewa", "money"), col("khalti", "Khalti", "money"), col("user", "Closed by"), col("note", "Note")],
    rows: (s, from, to) => s.all(`select d.business_date day, d.expected_cash_paisa expected, d.counted_cash_paisa counted, d.counted_cash_paisa - d.expected_cash_paisa difference, d.esewa_paisa esewa, d.khalti_paisa khalti, u.name user, d.note
      from daily_closings d join users u on u.id = d.created_by where d.business_date between ? and ? order by d.id desc`, from, to),
    noTotal: ["expected", "counted"],
  },
};

export function runReport(s: Store, name: string, from: string, to: string): Report {
  const r = Object.hasOwn(REPORTS, name) ? REPORTS[name]! : null;
  if (!r) throw new AppError("not_found", 404);
  const rows = r.rows(s, from, to), totals: Record<string, number> = {};
  for (const c of r.columns) if ((c.type === "money" || c.type === "number") && !r.noTotal?.includes(c.key)) totals[c.key] = rows.reduce((a, x) => a + Number(x[c.key] ?? 0), 0);
  return { name, ranged: r.ranged, columns: r.columns, rows, totals };
}
const total = (name: string, columns: Report["columns"], rows: Row[], skip: string[] = []): Report => ({ name, ranged: false, columns, rows, totals: Object.fromEntries(columns.filter((c) => (c.type === "money" || c.type === "number") && !skip.includes(c.key)).map((c) => [c.key, rows.reduce((a, x) => a + Number(x[c.key] ?? 0), 0)])) });
const ALL = 20_000;
/** The lists on other pages as files, with the same filters as the page. */
export const LISTS: Record<string, { title: string; make: (s: Store, f: Record<string, string | undefined>) => Report }> = {
  bills: { title: "Sales and bills", make: (s, f) => {
    const { rows } = listSales(s, { ...f, offset: 0, limit: ALL }), paid = new Map(s.all<{ id: number; cash: number; esewa: number; khalti: number }>("select sale_id id, sum(iif(method = 'cash', amount_paisa, 0)) cash, sum(iif(method = 'esewa', amount_paisa, 0)) esewa, sum(iif(method = 'khalti', amount_paisa, 0)) khalti from sale_payments group by sale_id").map((x) => [x.id, x]));
    // A voided bill is listed with no amounts, so the totals are right.
    return total("bills", [col("no", "Bill no."), col("day", "Date", "date"), col("customer", "Customer"), col("total", "Total", "money"), col("cash", "Cash", "money"), col("esewa", "eSewa", "money"), col("khalti", "Khalti", "money"), col("credit", "Credit (Udharo)", "money"), col("returned", "Returns", "money"), col("status", "Status"), col("user", "Served by")],
      rows.map((x) => { const p = paid.get(x.id), live = <T,>(v: T) => (x.voidedAt ? null : v); return { no: `${x.fiscalYear}-${String(x.billSeq).padStart(6, "0")}`, day: x.businessDate, customer: x.customerName, total: live(x.totalPaisa), cash: live(p?.cash ?? 0), esewa: live(p?.esewa ?? 0), khalti: live(p?.khalti ?? 0), credit: live(x.creditPaisa), returned: live(x.returnedPaisa), status: x.voidedAt ? "voided" : "saved", user: x.userName }; }));
  } },
  medicines: { title: "Stock", make: (s, f) => total("medicines", [col("medicine", "Medicine"), col("generic", "Generic name"), col("category", "Category"), col("shelf", "Shelf"), col("units", "Units", "number"), col("level", "Reorder level", "number"), col("price", "Pack price", "money"), col("expiry", "Next expiry", "date")],
    listMedicines(s, { ...f, offset: 0, limit: ALL }).rows.map((m) => ({ medicine: [m.brandName, m.strength, m.form].filter(Boolean).join(" "), generic: m.genericName, category: m.category, shelf: m.shelfLocation, units: m.stockUnits, level: m.reorderLevelUnits, price: m.sellPackPaisa, expiry: m.nextExpiry })), ["level", "price"]) },
  customers: { title: "Credit (Udharo)", make: (s, f) => total("customers", [col("name", "Customer"), col("phone", "Phone"), col("address", "Address"), col("lastPayment", "Last payment", "date"), col("balancePaisa", "Balance", "money")], listCustomers(s, f.q ?? "", f.show, f.sort, ALL) as Row[]) },
  purchases: { title: "Purchases", make: (s, f) => total("purchases", [col("supplierBillNo", "Supplier bill"), col("supplierName", "Supplier"), col("billDate", "Bill date", "date"), col("items", "Items", "number"), col("total", "Total", "money"), col("paid", "Paid with bill", "money"), col("status", "Status")],
    listPurchases(s, true, { ...f, supplier: Number(f.supplier) || 0, offset: 0, limit: ALL }).rows.map((x) => ({ ...x, total: x.voidedAt ? null : x.totalPaisa!, paid: x.voidedAt ? null : x.paidPaisa!, status: x.voidedAt ? "voided" : "saved" }))) },
  suppliers: { title: "Suppliers", make: (s) => total("suppliers", [col("name", "Supplier"), col("phone", "Phone"), col("address", "Address"), col("duePaisa", "Amount due", "money")], listSuppliers(s, true) as Row[]) },
  reorder: { title: "Medicines to reorder", make: (s) => total("reorder", [col("medicine", "Medicine"), col("manufacturer", "Manufacturer"), col("supplierName", "Last supplier"), col("stockUnits", "Units", "number"), col("reorderLevelUnits", "Reorder level", "number")], (reorderList(s) as Row[]).map((m) => ({ ...m, medicine: [m.brandName, m.strength, m.form].filter(Boolean).join(" ") }) as Row), ["stockUnits", "reorderLevelUnits"]) },
};
export const REPORT_TITLES: Record<string, string> = { sales: "Sales", profit: "Profit", "stock-value": "Stock value", expiry: "Expiry", losses: "Losses and adjustments", dues: "Supplier dues", udharo: "Credit (Udharo) balances", closings: "Past closings" };

export function dashboard(s: Store, isOwner: boolean) {
  const today = s.today(), cfg = getConfig(s), [a, b, c] = cfg.alerts.expiryDays;
  const count = (from: string | null, to: string) => s.num("select count(*) from batches where qty_on_hand > 0 and expiry_date <= ? and expiry_date >= ?", to, from ?? "0000");
  const reg = cfg.shop.registrationExpiry, yesterday = addDays(today, -1);
  /** Sales less returns on a day, up to a moment, so half of today is not compared with all of yesterday. */
  const net = (day: string, until = "9999") => s.num("select coalesce(sum(total_paisa), 0) from sales where business_date = ? and voided_at is null and created_at <= ?", day, until) - s.num("select coalesce(sum(total_paisa), 0) from returns where business_date = ? and created_at <= ?", day, until);
  const top = s.get<{ name: string; paisa: number }>("select i.medicine_name name, sum(i.net_paisa) paisa from sale_items i join sales x on x.id = i.sale_id where x.business_date = ? and x.voided_at is null group by i.medicine_id order by paisa desc, name limit 1", today);
  return {
    today, expiryDays: cfg.alerts.expiryDays,
    expired: count(null, addDays(today, -1)), soon: [count(today, addDays(today, a)), count(addDays(today, a + 1), addDays(today, b)), count(addDays(today, b + 1), addDays(today, c))],
    lowStock: reorderList(s).length, registrationExpiry: reg && reg <= addDays(today, c) ? reg : null, clockProblem: clockProblem(s),
    billsToday: s.num("select count(*) from sales where business_date = ? and voided_at is null", today),
    topMedicine: top?.name ?? null, medicinesToday: s.num("select count(distinct i.medicine_id) from sale_items i join sales x on x.id = i.sale_id where x.business_date = ? and x.voided_at is null", today),
    lastBackup: readSetting<{ at: string }>(s, "last_backup")?.at ?? null, now: s.nowIso(), backupError: isOwner ? readSetting<string>(s, "backup_error") : null,
    hasMedicines: s.num("select exists(select 1 from medicines)") === 1,
    ...(isOwner ? {
      salesTodayPaisa: net(today), yesterdayPaisa: net(yesterday), yesterdayByNowPaisa: net(yesterday, new Date(s.now().getTime() - 86_400_000).toISOString()), topMedicinePaisa: top?.paisa ?? 0,
      creditTodayPaisa: s.num("select coalesce(sum(credit_paisa), 0) from sales where business_date = ? and voided_at is null", today), receivedTodayPaisa: s.num("select coalesce(sum(amount_paisa), 0) from customer_payments where business_date = ? and voided_at is null", today),
      week: [6, 5, 4, 3, 2, 1, 0].map((n) => ({ day: addDays(today, -n), paisa: net(addDays(today, -n)) })),
      udharoPaisa: s.num(CREDIT_TOTAL),
      supplierDuePaisa: (listSuppliers(s, true) as { duePaisa: number }[]).reduce((t, x) => t + x.duePaisa, 0),
    } : {}),
  };
}

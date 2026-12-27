import { addDays } from "@shared/dates.ts";
import { paisaToText } from "@shared/money.ts";
import { toCsv } from "@shared/csv.ts";
import { AppError } from "../errors.ts";
import type { Store } from "../store.ts";
import { clockProblem, getConfig, readSetting } from "./common.ts";
import { BALANCE } from "./customers.ts";
import { expiryList, reorderList } from "./stock.ts";
import { listSuppliers } from "./purchases.ts";

export type ColumnType = "text" | "date" | "money" | "number";
export interface Report { name: string; ranged: boolean; columns: { key: string; label: string; type: ColumnType }[]; rows: Record<string, string | number | null>[]; totals: Record<string, number> }
type Row = Report["rows"][number];
const col = (key: string, label: string, type: ColumnType = "text") => ({ key, label, type });

const REPORTS: Record<string, { ranged: boolean; columns: Report["columns"]; rows: (s: Store, from: string, to: string) => Row[]; noTotal?: string[] }> = {
  sales: {
    ranged: true,
    columns: [col("day", "Date", "date"), col("bills", "Bills", "number"), col("total", "Sales", "money"), col("cash", "Cash", "money"), col("esewa", "eSewa", "money"), col("khalti", "Khalti", "money"), col("credit", "Udharo", "money"), col("returned", "Returns", "money"), col("net", "Net sales", "money")],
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
    rows: (s) => s.all(`select * from (select c.name, c.phone, ${BALANCE} balance, (select max(business_date) from customer_payments where customer_id = c.id and voided_at is null) last_payment from customers c) where balance <> 0 order by balance desc`),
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
export function reportCsv(r: Report): string {
  const out = (c: Report["columns"][number], v: string | number | null | undefined) => (v === null || v === undefined ? "" : c.type === "money" ? paisaToText(Number(v)) : v);
  const rows = r.rows.map((x) => r.columns.map((c) => out(c, x[c.key])));
  return toCsv([r.columns.map((c) => c.label + (c.type === "money" ? " (Rs)" : "")), ...rows, r.columns.map((c, i) => (c.key in r.totals ? out(c, r.totals[c.key]) : i === 0 ? "Total" : ""))]);
}

export function dashboard(s: Store, isOwner: boolean) {
  const today = s.today(), cfg = getConfig(s), [a, b, c] = cfg.alerts.expiryDays;
  const count = (from: string | null, to: string) => s.num("select count(*) from batches where qty_on_hand > 0 and expiry_date <= ? and expiry_date >= ?", to, from ?? "0000");
  const reg = cfg.shop.registrationExpiry;
  return {
    today, expiryDays: cfg.alerts.expiryDays,
    expired: count(null, addDays(today, -1)), soon: [count(today, addDays(today, a)), count(addDays(today, a + 1), addDays(today, b)), count(addDays(today, b + 1), addDays(today, c))],
    lowStock: reorderList(s).length, registrationExpiry: reg && reg <= addDays(today, c) ? reg : null, clockProblem: clockProblem(s),
    billsToday: s.num("select count(*) from sales where business_date = ? and voided_at is null", today),
    lastBackup: readSetting<{ at: string }>(s, "last_backup")?.at ?? null, now: s.nowIso(), backupError: isOwner ? readSetting<string>(s, "backup_error") : null,
    hasMedicines: s.num("select exists(select 1 from medicines)") === 1,
    ...(isOwner ? {
      salesTodayPaisa: s.num("select coalesce(sum(total_paisa), 0) from sales where business_date = ? and voided_at is null", today) - s.num("select coalesce(sum(total_paisa), 0) from returns where business_date = ?", today),
      udharoPaisa: s.num(`select coalesce(sum(${BALANCE}), 0) from customers c`),
      supplierDuePaisa: (listSuppliers(s, true) as { duePaisa: number }[]).reduce((t, x) => t + x.duePaisa, 0),
    } : {}),
  };
}

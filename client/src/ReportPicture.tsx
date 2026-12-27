import { addDays, BS_MONTHS_EN, BS_MONTHS_NE, daysBetween, formatBs, neDigits, toBs } from "@shared/dates.ts";
import { formatRs } from "@shared/money.ts";
import type { ReactNode } from "react";
import type { Report } from "../../server/src/services/reports.ts";
import { Bars, Columns, type Point } from "./charts.tsx";
import { useT } from "./i18n.ts";
import { MOVES } from "./pages/Stock.tsx";
import { Section, useMe } from "./ui.tsx";

type Row = Report["rows"][number];
const n = (r: Row, k: string) => Number(r[k] ?? 0), share = (part: number, all: number) => (all > 0 ? Math.round((part / all) * 100) : 0);
/** The ten largest rows, with the rest added together so nothing is hidden. */
function top(rows: Row[], name: string, value: string, other: (count: number) => string): Point[] {
  const all = rows.map((r, i) => ({ key: String(i), label: String(r[name] || "-"), short: "", value: n(r, value) })).filter((p) => p.value !== 0).sort((a, b) => b.value - a.value), rest = all.slice(10);
  return rest.length > 1 ? [...all.slice(0, 10), { key: "other", label: other(rest.length), short: "", value: rest.reduce((a, p) => a + p.value, 0) }] : all;
}
function groups(rows: Row[], of: (r: Row) => string, value: string, names: [string, string][]): Point[] {
  return names.map(([key, label]) => ({ key, label, short: "", value: rows.filter((r) => of(r) === key).reduce((a, r) => a + n(r, value), 0) }));
}

/** The main points of a report in words and a picture. The full list is always below. */
export function ReportPicture({ r }: { r: Report & { from: string; to: string } }) {
  const t = useT(), { today, config } = useMe(); if (!r.rows.length) return null;
  const date = (d: string) => formatBs(d, t.lang), other = (count: number) => t("All others: {n}", { n: count }), sum = (k: string) => r.totals[k] ?? 0, most = (p: Point[]) => p.find((x) => x.key !== "other");
  const axis = (paisa: number) => { const v = paisa / 100, a = Math.abs(v); return a >= 100_000 ? t("{n} lakh", { n: +(v / 100_000).toFixed(1) }) : a >= 1000 ? t("{n}k", { n: +(v / 1000).toFixed(1) }) : String(+v.toFixed(1)); };
  /** One bar a day, or one for each Nepali month when the range is long. Days without business show as zero. */
  const byTime = (key: string): { points: Point[]; monthly: boolean } => {
    const monthly = daysBetween(r.from, r.to) > 62, map = new Map<string, Point>();
    for (let d = r.from; d <= r.to; d = addDays(d, 1)) { const b = toBs(d); if (!b) continue; const id = monthly ? `${b.year}-${b.month}` : d, month = (t.lang === "ne" ? BS_MONTHS_NE : BS_MONTHS_EN)[b.month - 1]!, num = (x: number) => (t.lang === "ne" ? neDigits(x) : String(x)); if (!map.has(id)) map.set(id, { key: id, label: monthly ? `${month} ${num(b.year)}` : date(d), short: monthly ? month : `${num(b.day)} ${month}`, value: 0 }); }
    for (const x of r.rows) { const d = String(x.day), b = toBs(d), p = map.get(monthly && b ? `${b.year}-${b.month}` : d); if (p) p.value += n(x, key); }
    return { points: [...map.values()], monthly };
  };
  const show = (title: string, words: (string | false)[], charts: ReactNode) => <Section title={title}><div className="flex flex-col gap-5 p-4"><ul className="flex max-w-3xl flex-col gap-1 text-base">{words.filter(Boolean).map((w) => <li key={String(w)}>{w}</li>)}</ul>{charts}</div></Section>;
  const chart = (title: string, body: ReactNode) => <div><h3 className="mb-3 font-semibold">{title}</h3>{body}</div>;

  if (r.name === "sales") {
    const { points, monthly } = byTime("net"), best = [...r.rows].sort((a, b) => n(b, "net") - n(a, "net"))[0]!, paid = ([["cash", t("Cash")], ["esewa", t("eSewa")], ["khalti", t("Khalti")], ["credit", t("Udharo")]] as [string, string][]).map(([key, label]) => ({ key, label, short: "", value: sum(key) })), main = [...paid].sort((a, b) => b.value - a.value)[0]!, busy = r.rows.filter((x) => n(x, "bills")).length;
    return show(t("In short"), [t("Net sales were {total}. Number of bills: {n}.", { total: formatRs(sum("net")), n: sum("bills") }), busy > 1 && t("That is about {amount} for each day with sales.", { amount: formatRs(Math.round(sum("net") / busy)) }), t("The best day was {date}, with {amount}.", { date: date(String(best.day)), amount: formatRs(n(best, "net")) }), sum("total") > 0 && t("Most sales were paid by {method}: {percent}%.", { method: main.label, percent: share(main.value, sum("total")) }), sum("returned") > 0 && t("Customers returned goods worth {amount}.", { amount: formatRs(sum("returned")) })],
      <>{chart(monthly ? t("Net sales each month (Rs)") : t("Net sales each day (Rs)"), <Columns points={points} format={formatRs} axis={axis} label={monthly ? t("Net sales each month (Rs)") : t("Net sales each day (Rs)")} />)}{chart(t("How customers paid"), <Bars points={paid} format={formatRs} label={t("How customers paid")} />)}</>);
  }
  if (r.name === "profit") {
    const p = top(r.rows, "medicine", "profit", other), loss = r.rows.filter((x) => n(x, "profit") < 0).length;
    return show(t("In short"), [t("Profit was {profit} on net sales of {sales}.", { profit: formatRs(sum("profit")), sales: formatRs(sum("sales")) }), sum("sales") > 0 && t("Out of every Rs 100 sold, about Rs {n} was profit.", { n: share(sum("profit"), sum("sales")) }), !!most(p) && t("{name} earned the most: {amount}.", { name: most(p)!.label, amount: formatRs(most(p)!.value) }), loss > 0 && t("Medicines sold at a loss: {n}. They are at the end of the full list.", { n: loss })], chart(t("Medicines that earned the most profit"), <Bars points={p} format={formatRs} label={t("Medicines that earned the most profit")} />));
  }
  if (r.name === "stock-value") {
    const p = top(r.rows, "medicine", "cost", other);
    return show(t("In short"), [t("The stock cost {cost} and is worth {mrp} at MRP.", { cost: formatRs(sum("cost")), mrp: formatRs(sum("mrp")) }), !!most(p) && t("{name} holds the most money: {amount}.", { name: most(p)!.label, amount: formatRs(most(p)!.value) }), sum("expired") > 0 && t("{n} units have expired and cannot be sold.", { n: sum("expired") })], chart(t("Medicines holding the most money, at cost"), <Bars points={p} format={formatRs} label={t("Medicines holding the most money, at cost")} />));
  }
  if (r.name === "expiry") {
    const [a, b, c] = config.alerts.expiryDays, of = (x: Row) => { const d = daysBetween(today, String(x.expiry)); return d < 0 ? "x" : d <= a ? "a" : d <= b ? "b" : "c"; };
    const p = groups(r.rows, of, "cost", [["x", t("Expired")], ["a", t("Expiring within {n} days", { n: a })], ["b", t("Expiring in {a} to {b} days", { a: a + 1, b })], ["c", t("Expiring in {a} to {b} days", { a: b + 1, b: c })]]);
    return show(t("In short"), [t("Expired and soon-to-expire stock cost {amount}. Number of batches: {n}.", { n: r.rows.length, amount: formatRs(sum("cost")) }), p[0]!.value > 0 && t("Stock that cost {amount} has already expired.", { amount: formatRs(p[0]!.value) }), p[1]!.value > 0 && t("Act first on stock worth {amount} that expires within {n} days.", { amount: formatRs(p[1]!.value), n: a })], chart(t("Cost of stock by time left"), <Bars points={p} format={formatRs} label={t("Cost of stock by time left")} />));
  }
  if (r.name === "losses") {
    const rows = r.rows.map((x) => ({ ...x, lost: -n(x, "cost") })), p = groups(rows, (x) => String(x.type), "lost", ["disposal", "damaged_out", "adjustment"].map((k) => [k, t(MOVES[k]!)])).filter((x) => x.value !== 0), total = rows.reduce((a, x) => a + x.lost, 0);
    return show(t("In short"), [total >= 0 ? t("Stock that cost {amount} was lost.", { amount: formatRs(total) }) : t("Corrections added stock that cost {amount}.", { amount: formatRs(-total) })], p.length > 0 && chart(t("Cost of lost stock by reason"), <Bars points={p} format={formatRs} label={t("Cost of lost stock by reason")} />));
  }
  if (r.name === "dues" || r.name === "udharo") {
    const due = r.name === "dues", key = due ? "due" : "balance", p = top(r.rows.filter((x) => n(x, key) > 0), "name", key, other), total = p.reduce((a, x) => a + x.value, 0), title = due ? t("Suppliers owed the most") : t("Customers who owe the most"); if (!p.length) return null;
    return show(t("In short"), [due ? t("The shop owes {amount}. Number of suppliers: {n}.", { amount: formatRs(total), n: r.rows.filter((x) => n(x, key) > 0).length }) : t("Customers owe the shop {amount}. Number of customers: {n}.", { amount: formatRs(total), n: r.rows.filter((x) => n(x, key) > 0).length }), t("{name} has the largest balance: {amount}.", { name: most(p)!.label, amount: formatRs(most(p)!.value) })], chart(title, <Bars points={p} format={formatRs} label={title} />));
  }
  if (r.name === "closings") {
    const { points, monthly } = byTime("difference"), off = r.rows.filter((x) => n(x, "difference") !== 0).length, d = sum("difference"), title = monthly ? t("Cash difference each month (Rs)") : t("Cash difference each day (Rs)");
    return show(t("In short"), [off ? t("Cash did not match in {n} of {all} closings.", { n: off, all: r.rows.length }) : t("Cash matched in all {n} closings.", { n: r.rows.length }), d < 0 && t("In total, {amount} was missing.", { amount: formatRs(-d) }), d > 0 && t("In total, there was {amount} extra.", { amount: formatRs(d) })], off > 0 && chart(title, <><Columns points={points} format={formatRs} axis={axis} label={title} /><p className="mt-2 text-sm text-muted">{t("Bars above the line mean extra cash. Bars below it mean missing cash.")}</p></>));
  }
  return null;
}

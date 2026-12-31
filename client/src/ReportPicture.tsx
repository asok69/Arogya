import { addDays, BS_MONTHS_EN, BS_MONTHS_NE, daysBetween, formatBs, neDigits, toBs } from "@shared/dates.ts";
import { formatRs } from "@shared/money.ts";
import { AlertTriangle, Award, CalendarCheck2, CheckCircle2, CreditCard, Gauge, PackageX, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import type { Report } from "../../server/src/services/reports.ts";
import type { RangedReport } from "./pages/Reports.tsx";
import { axisText, Bars, Columns, type Point } from "./charts.tsx";
import { useT } from "./i18n.ts";
import { MOVES } from "./pages/Stock.tsx";
import { Highlight, Section, Stat, useMe, type HighlightPoint } from "./ui.tsx";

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

/** The highlight of a report: one big number, what stands out, and pictures. The full list is always below. */
export function ReportPicture({ r, before }: { r: RangedReport; before?: RangedReport | undefined }) {
  const t = useT(), { today, config } = useMe(); if (!r.rows.length) return null;
  const date = (d: string) => formatBs(d, t.lang), other = (count: number) => t("All others: {n}", { n: count }), sum = (k: string) => r.totals[k] ?? 0, most = (p: Point[]) => p.find((x) => x.key !== "other");
  const axis = axisText(t);
  /** One bar a day, or one for each Nepali month when the range is long. Days without business show as zero. */
  const byTime = (key: string): { points: Point[]; monthly: boolean } => {
    const monthly = daysBetween(r.from, r.to) > 62, map = new Map<string, Point>();
    for (let d = r.from; d <= r.to; d = addDays(d, 1)) { const b = toBs(d); if (!b) continue; const id = monthly ? `${b.year}-${b.month}` : d, month = (t.lang === "ne" ? BS_MONTHS_NE : BS_MONTHS_EN)[b.month - 1]!, num = (x: number) => (t.lang === "ne" ? neDigits(x) : String(x)); if (!map.has(id)) map.set(id, { key: id, label: monthly ? `${month} ${num(b.year)}` : date(d), short: monthly ? month : `${num(b.day)} ${month}`, value: 0 }); }
    for (const x of r.rows) { const d = String(x.day), b = toBs(d), p = map.get(monthly && b ? `${b.year}-${b.month}` : d); if (p) p.value += n(x, key); }
    return { points: [...map.values()], monthly };
  };
  const oneDay = r.from === r.to, period = !r.ranged ? date(today) : oneDay ? date(r.from) : `${date(r.from)} – ${date(r.to)}`;
  const show = (o: { label: string; value: string; key?: string; points: HighlightPoint[]; stats?: [string, string | number][]; charts?: ReactNode }) => {
    const was = o.key && before ? (before.totals[o.key] ?? 0) : 0, change = was > 0 ? Math.round(((sum(o.key!) - was) / was) * 100) : null;
    return <><Highlight title={r.ranged && oneDay ? t("Highlight of the day") : t("Highlights")} period={period} label={o.label} value={o.value} points={o.points} change={change === null ? undefined : { down: change < 0, text: change === 0 ? t("Same as the period before") : change > 0 ? t("{n}% more than the period before", { n: change }) : t("{n}% less than the period before", { n: -change }) }} />
      {o.stats && <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">{o.stats.map(([l, v]) => <Stat key={l} label={l}>{v}</Stat>)}</dl>}{o.charts}</>;
  };
  const chart = (title: string, body: ReactNode, className = "") => <Section title={title} className={`min-w-0 ${className}`}><div className="p-4">{body}</div></Section>;

  if (r.name === "sales") {
    const { points, monthly } = byTime("net"), best = [...r.rows].sort((a, b) => n(b, "net") - n(a, "net"))[0]!, paid = ([["cash", t("Cash")], ["esewa", t("eSewa")], ["khalti", t("Khalti")], ["credit", t("Credit (Udharo)")]] as [string, string][]).map(([key, label]) => ({ key, label, short: "", value: sum(key) })), main = [...paid].sort((a, b) => b.value - a.value)[0]!, busy = r.rows.filter((x) => n(x, "bills")).length, title = monthly ? t("Net sales each month (Rs)") : t("Net sales each day (Rs)");
    return show({ label: t("Net sales"), value: formatRs(sum("net")), key: "net", points: [!oneDay && n(best, "net") > 0 && [Award, t("The best day was {date}, with {amount}.", { date: date(String(best.day)), amount: formatRs(n(best, "net")) })], sum("total") > 0 && [CreditCard, t("Most sales were paid by {method}: {percent}%.", { method: main.label, percent: share(main.value, sum("total")) })], sum("returned") > 0 ? [Undo2, t("Customers returned goods worth {amount}.", { amount: formatRs(sum("returned")) })] : [CheckCircle2, t("No goods were returned.")]],
      stats: [[t("Bills"), sum("bills")], [t("Average for each bill"), sum("bills") ? formatRs(Math.round(sum("total") / sum("bills"))) : "-"], oneDay ? [t("Returns"), formatRs(sum("returned"))] : [t("Average for each day with sales"), busy ? formatRs(Math.round(sum("net") / busy)) : "-"], [t("Given on Credit (Udharo)"), formatRs(sum("credit"))]],
      charts: <div className={`grid gap-4 ${oneDay ? "" : "xl:grid-cols-2"}`}>{!oneDay && chart(title, <Columns points={points} format={formatRs} axis={axis} label={title} />)}{chart(t("How customers paid"), <Bars points={paid} format={formatRs} label={t("How customers paid")} />)}</div> });
  }
  if (r.name === "profit") {
    const p = top(r.rows, "medicine", "profit", other), loss = r.rows.filter((x) => n(x, "profit") < 0).length;
    return show({ label: t("Profit"), value: formatRs(sum("profit")), key: "profit", points: [sum("sales") > 0 && [Gauge, t("Out of every Rs 100 sold, about Rs {n} was profit.", { n: share(sum("profit"), sum("sales")) })], !!most(p) && [Award, t("{name} earned the most: {amount}.", { name: most(p)!.label, amount: formatRs(most(p)!.value) })], loss > 0 && [AlertTriangle, t("Medicines sold at a loss: {n}. They are at the end of the full list.", { n: loss })]],
      stats: [[t("Net sales"), formatRs(sum("sales"))], [t("Cost"), formatRs(sum("cost"))], [t("Units sold"), sum("units")], [t("Different medicines sold"), r.rows.length]], charts: chart(t("Medicines that earned the most profit"), <Bars points={p} format={formatRs} label={t("Medicines that earned the most profit")} />) });
  }
  if (r.name === "stock-value") {
    const p = top(r.rows, "medicine", "cost", other);
    return show({ label: t("Money held in stock, at cost"), value: formatRs(sum("cost")), points: [[Gauge, t("At MRP it is worth {mrp}.", { mrp: formatRs(sum("mrp")) })], !!most(p) && [Award, t("{name} holds the most money: {amount}.", { name: most(p)!.label, amount: formatRs(most(p)!.value) })], sum("expired") > 0 ? [PackageX, t("{n} units have expired and cannot be sold.", { n: sum("expired") })] : [CheckCircle2, t("No stock has expired.")]], charts: chart(t("Medicines holding the most money, at cost"), <Bars points={p} format={formatRs} label={t("Medicines holding the most money, at cost")} />) });
  }
  if (r.name === "expiry") {
    const [a, b, c] = config.alerts.expiryDays, of = (x: Row) => { const d = daysBetween(today, String(x.expiry)); return d < 0 ? "x" : d <= a ? "a" : d <= b ? "b" : "c"; };
    const p = groups(r.rows, of, "cost", [["x", t("Expired")], ["a", t("Expiring within {n} days", { n: a })], ["b", t("Expiring in {a} to {b} days", { a: a + 1, b })], ["c", t("Expiring in {a} to {b} days", { a: b + 1, b: c })]]);
    return show({ label: t("Expired and soon-to-expire stock, at cost"), value: formatRs(sum("cost")), points: [[CalendarCheck2, t("Batches to check: {n}.", { n: r.rows.length })], p[0]!.value > 0 && [PackageX, t("Stock that cost {amount} has already expired.", { amount: formatRs(p[0]!.value) })], p[1]!.value > 0 && [AlertTriangle, t("Act first on stock worth {amount} that expires within {n} days.", { amount: formatRs(p[1]!.value), n: a })]], charts: chart(t("Cost of stock by time left"), <Bars points={p} format={formatRs} label={t("Cost of stock by time left")} />) });
  }
  if (r.name === "losses") {
    const rows = r.rows.map((x) => ({ ...x, lost: -n(x, "cost") })), p = groups(rows, (x) => String(x.type), "lost", ["disposal", "damaged_out", "adjustment"].map((k) => [k, t(MOVES[k]!)])).filter((x) => x.value !== 0), total = rows.reduce((a, x) => a + x.lost, 0), worst = [...p].sort((a, b) => b.value - a.value)[0];
    return show({ label: total >= 0 ? t("Lost stock, at cost") : t("Stock added by corrections, at cost"), value: formatRs(Math.abs(total)), points: [!!worst && worst.value > 0 && [PackageX, t("The biggest reason was {name}: {amount}.", { name: worst.label, amount: formatRs(worst.value) })], [CalendarCheck2, t("Times stock was corrected or removed: {n}.", { n: r.rows.length })]], charts: p.length > 0 && chart(t("Cost of lost stock by reason"), <Bars points={p} format={formatRs} label={t("Cost of lost stock by reason")} />) });
  }
  if (r.name === "dues" || r.name === "udharo") {
    const due = r.name === "dues", key = due ? "due" : "balance", owed = r.rows.filter((x) => n(x, key) > 0), p = top(owed, "name", key, other), total = p.reduce((a, x) => a + x.value, 0), title = due ? t("Suppliers owed the most") : t("Customers who owe the most"); if (!p.length) return null;
    const never = due ? 0 : owed.filter((x) => !x.lastPayment).length;
    return show({ label: due ? t("The shop owes suppliers") : t("Total customers owe the shop"), value: formatRs(total), points: [[CreditCard, due ? t("Number of suppliers: {n}.", { n: owed.length }) : t("Number of customers: {n}.", { n: owed.length })], [Award, t("{name} has the largest balance: {amount}.", { name: most(p)!.label, amount: formatRs(most(p)!.value) })], never > 0 && [AlertTriangle, t("Customers who have never paid any of it back: {n}.", { n: never })]], charts: chart(title, <Bars points={p} format={formatRs} label={title} />) });
  }
  if (r.name === "closings") {
    const { points, monthly } = byTime("difference"), off = r.rows.filter((x) => n(x, "difference") !== 0).length, d = sum("difference"), title = monthly ? t("Cash difference each month (Rs)") : t("Cash difference each day (Rs)");
    return show({ label: d < 0 ? t("Missing cash") : d > 0 ? t("Extra cash") : t("Cash difference"), value: formatRs(Math.abs(d)), points: [off ? [AlertTriangle, t("Cash did not match in {n} of {all} closings.", { n: off, all: r.rows.length })] : [CheckCircle2, t("Cash matched in all {n} closings.", { n: r.rows.length })]], charts: off > 0 && chart(title, <><Columns points={points} format={formatRs} axis={axis} label={title} /><p className="mt-2 text-sm text-muted">{t("Bars above the line mean extra cash. Bars below it mean missing cash.")}</p></>) });
  }
  return null;
}

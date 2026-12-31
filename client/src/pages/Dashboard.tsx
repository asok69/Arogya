import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Award, CheckCircle2, HandCoins, History, Plus, UserRound, XCircle } from "lucide-react";
import { Link } from "react-router";
import { BS_MONTHS_EN, BS_MONTHS_NE, formatBs, neDigits, toBs } from "@shared/dates.ts";
import { formatRs } from "@shared/money.ts";
import { get, post } from "../api.ts";
import { axisText, Columns } from "../charts.tsx";
import { useT } from "../i18n.ts";
import { Button, Highlight, LinkButton, Loaded, Money, Notice, Page, Section, Stat, TextLink, TimeText, useMe, useSave } from "../ui.tsx";

interface Data { today: string; now: string; expiryDays: number[]; expired: number; soon: number[]; lowStock: number; registrationExpiry: string | null; clockProblem: string | null; billsToday: number; lastBackup: string | null; backupError: string | null; hasMedicines: boolean; topMedicine: string | null; medicinesToday: number; salesTodayPaisa?: number; yesterdayPaisa?: number; yesterdayByNowPaisa?: number; topMedicinePaisa?: number; creditTodayPaisa?: number; receivedTodayPaisa?: number; week?: { day: string; paisa: number }[]; udharoPaisa?: number; supplierDuePaisa?: number }

export function Dashboard() {
  const t = useT(), me = useMe(), q = useQuery({ queryKey: ["dashboard"], queryFn: () => get<Data>("/dashboard"), refetchOnMount: "always" });
  const clock = useSave(() => post("/clock/confirm"), { done: t("Date confirmed") }), backup = useSave(() => post("/backups"), { done: t("Backup saved") });
  return <Page title={t("Dashboard")} action={<LinkButton to="/sale" variant="primary"><Plus size={18} aria-hidden />{t("New Sale")}</LinkButton>}><Loaded q={q}>{(d) => {
    const old = !d.lastBackup || Date.parse(d.now) - Date.parse(d.lastBackup) > 2 * 86_400_000;
    const alerts: [number, string, string, "error" | "warn" | "plain"][] = [
      [d.expired, t("Expired batches"), "/stock/expiry", "error"], [d.soon[0]!, t("Expiring within {n} days", { n: d.expiryDays[0]! }), "/stock/expiry", "warn"], [d.soon[1]!, t("Expiring in {a} to {b} days", { a: d.expiryDays[0]! + 1, b: d.expiryDays[1]! }), "/stock/expiry", "warn"],
      [d.soon[2]!, t("Expiring in {a} to {b} days", { a: d.expiryDays[1]! + 1, b: d.expiryDays[2]! }), "/stock/expiry", "plain"], [d.lowStock, t("Medicines to reorder"), "/stock/reorder", "warn"],
    ];
    const owner = d.salesTodayPaisa !== undefined, sales = d.salesTodayPaisa ?? 0, was = d.yesterdayByNowPaisa ?? 0, change = owner && was > 0 && d.billsToday > 0 ? Math.round(((sales - was) / was) * 100) : null;
    const short = (day: string) => { const b = toBs(day); return b ? (t.lang === "ne" ? `${neDigits(b.day)} ${BS_MONTHS_NE[b.month - 1]}` : `${b.day} ${BS_MONTHS_EN[b.month - 1]}`) : day; };
    return <>
      {d.clockProblem && <Notice tone="error" action={me.can("settings") && <Button busy={clock.busy} onClick={() => clock.run(undefined)}>{t("Today's date is right")}</Button>}>{t("Sales are paused. The computer date is {today}, but the last bill was made on {last}. Correct the computer date first.", { today: formatBs(d.today, t.lang), last: formatBs(d.clockProblem, t.lang) })}</Notice>}{clock.message}
      {!me.config.shop.name && me.can("settings") && <Notice action={<TextLink to="/settings/shop">{t("Enter shop details")}</TextLink>}>{t("Add the shop name and address, so they appear on receipts.")}</Notice>}
      {!d.hasMedicines && <Notice action={me.can("data") ? <TextLink to="/settings/data">{t("Import from CSV")}</TextLink> : null}>{t("There are no medicines yet. Import a list, or add them when you receive stock.")}</Notice>}
      {d.registrationExpiry && <Notice tone={d.registrationExpiry < d.today ? "error" : "warn"}>{d.registrationExpiry < d.today ? t("The pharmacy registration expired on {date}.", { date: formatBs(d.registrationExpiry, t.lang) }) : t("The pharmacy registration must be renewed by {date}.", { date: formatBs(d.registrationExpiry, t.lang) })}</Notice>}
      <Highlight title={t("Highlight of the day")} period={`${formatBs(d.today, t.lang)} (${d.today})`} label={owner ? t("Net sales today") : t("Bills made today")} value={owner ? formatRs(sales) : String(d.billsToday)}
        change={change === null ? undefined : { down: change < 0, text: change === 0 ? t("Same as yesterday at this time") : change > 0 ? t("{n}% more than yesterday at this time", { n: change }) : t("{n}% less than yesterday at this time", { n: -change }) }}
        points={[!d.billsToday && [History, t("No sales yet today.")], !!d.topMedicine && [Award, owner ? t("{name} sold the most: {amount}.", { name: d.topMedicine, amount: formatRs(d.topMedicinePaisa!) }) : t("{name} sold the most today.", { name: d.topMedicine })], !owner && d.billsToday > 0 && [CheckCircle2, t("Different medicines sold today: {n}.", { n: d.medicinesToday })],
          owner && [History, t("Sales for the whole of yesterday were {amount}.", { amount: formatRs(d.yesterdayPaisa!) })], owner && d.creditTodayPaisa! > 0 && [UserRound, t("Given on Credit (Udharo) today: {amount}.", { amount: formatRs(d.creditTodayPaisa!) })], owner && d.receivedTodayPaisa! > 0 && [HandCoins, t("Old credit paid back today: {amount}.", { amount: formatRs(d.receivedTodayPaisa!) })]]} />
      {owner && <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label={t("Bills made today")}>{d.billsToday}</Stat><Stat label={t("Different medicines sold")}>{d.medicinesToday}</Stat><Stat label={t("Customers owe the shop")}><Money paisa={d.udharoPaisa!} /></Stat><Stat label={t("The shop owes suppliers")}><Money paisa={d.supplierDuePaisa!} /></Stat></dl>}
      <div className={`grid items-start gap-4 ${d.week ? "xl:grid-cols-2" : ""}`}><section aria-labelledby="alerts" className="card"><h2 id="alerts" className="border-b border-line px-4 py-3 text-lg font-semibold">{t("Needs attention")}</h2><ul className="divide-y divide-line">{alerts.map(([n, label, to, tone]) => { const Icon = n === 0 ? CheckCircle2 : tone === "error" ? XCircle : AlertTriangle; return <li key={label}><Link to={to} className={`flex min-h-12 items-center gap-3 px-4 hover:bg-page -outline-offset-2 ${n === 0 || tone === "plain" ? "text-muted" : tone === "error" ? "text-error" : "text-warn"}`}><Icon size={20} aria-hidden /><span className="flex-1">{label}</span><span className="text-lg font-bold tabular-nums">{n}</span></Link></li>; })}</ul></section>
        {d.week && <Section title={t("Net sales in the last 7 days (Rs)")} className="min-w-0"><div className="p-4"><Columns points={d.week.map((x) => ({ key: x.day, label: formatBs(x.day, t.lang), short: short(x.day), value: x.paisa }))} format={formatRs} axis={axisText(t)} label={t("Net sales in the last 7 days (Rs)")} /></div></Section>}</div>
      <section aria-labelledby="backup" className="card flex flex-col gap-3 p-4"><h2 id="backup" className="text-lg font-semibold">{t("Backup")}</h2>{old ? <Notice tone="warn">{d.lastBackup ? t("The last backup is more than 2 days old.") : t("No backup has been made yet.")}</Notice> : null}{d.backupError && <Notice tone="error">{t("The last copy to your backup folder failed. Check that the drive is connected.")}</Notice>}{d.lastBackup && <p>{t("Last backup")}: <TimeText at={d.lastBackup} /></p>}{me.can("backup") && <div><Button busy={backup.busy} onClick={() => backup.run(undefined)}>{t("Back up now")}</Button></div>}{backup.message}</section></>;
  }}</Loaded></Page>;
}

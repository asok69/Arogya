import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { Link } from "react-router";
import { formatBs } from "@shared/dates.ts";
import { get, post } from "../api.ts";
import { useT } from "../i18n.ts";
import { Button, DateText, LinkButton, Loaded, Money, Notice, Page, TextLink, TimeText, useMe, useSave } from "../ui.tsx";

interface Data { today: string; now: string; expiryDays: number[]; expired: number; soon: number[]; lowStock: number; registrationExpiry: string | null; clockProblem: string | null; billsToday: number; lastBackup: string | null; backupError: string | null; hasMedicines: boolean; salesTodayPaisa?: number; udharoPaisa?: number; supplierDuePaisa?: number }

export function Dashboard() {
  const t = useT(), me = useMe(), q = useQuery({ queryKey: ["dashboard"], queryFn: () => get<Data>("/dashboard"), refetchOnMount: "always" });
  const clock = useSave(() => post("/clock/confirm"), { done: t("Date confirmed") }), backup = useSave(() => post("/backups"), { done: t("Backup saved") });
  return <Page title={t("Dashboard")} action={<LinkButton to="/sale" variant="primary">{t("New Sale")}</LinkButton>}><Loaded q={q}>{(d) => {
    const old = !d.lastBackup || Date.parse(d.now) - Date.parse(d.lastBackup) > 2 * 86_400_000;
    const alerts: [number, string, string, "error" | "warn" | "plain"][] = [
      [d.expired, t("Expired batches"), "/stock/expiry", "error"], [d.soon[0]!, t("Expiring within {n} days", { n: d.expiryDays[0]! }), "/stock/expiry", "warn"], [d.soon[1]!, t("Expiring in {a} to {b} days", { a: d.expiryDays[0]! + 1, b: d.expiryDays[1]! }), "/stock/expiry", "warn"],
      [d.soon[2]!, t("Expiring in {a} to {b} days", { a: d.expiryDays[1]! + 1, b: d.expiryDays[2]! }), "/stock/expiry", "plain"], [d.lowStock, t("Medicines to reorder"), "/stock/reorder", "warn"],
    ];
    return <><p className="-mt-3 text-muted"><DateText date={d.today} inline /></p>
      {d.clockProblem && <Notice tone="error" action={me.can("settings") && <Button busy={clock.busy} onClick={() => clock.run(undefined)}>{t("Today's date is right")}</Button>}>{t("Sales are paused. The computer date is {today}, but the last bill was made on {last}. Correct the computer date first.", { today: formatBs(d.today, t.lang), last: formatBs(d.clockProblem, t.lang) })}</Notice>}{clock.message}
      {!me.config.shop.name && me.can("settings") && <Notice action={<TextLink to="/settings/shop">{t("Enter shop details")}</TextLink>}>{t("Add the shop name and address, so they appear on receipts.")}</Notice>}
      {!d.hasMedicines && <Notice action={me.can("data") ? <TextLink to="/settings/data">{t("Import from CSV")}</TextLink> : null}>{t("There are no medicines yet. Import a list, or add them when you receive stock.")}</Notice>}
      {d.registrationExpiry && <Notice tone={d.registrationExpiry < d.today ? "error" : "warn"}>{d.registrationExpiry < d.today ? t("The pharmacy registration expired on {date}.", { date: formatBs(d.registrationExpiry, t.lang) }) : t("The pharmacy registration must be renewed by {date}.", { date: formatBs(d.registrationExpiry, t.lang) })}</Notice>}
      <section aria-labelledby="alerts" className="card"><h2 id="alerts" className="border-b border-line px-4 py-3 text-lg font-semibold">{t("Needs attention")}</h2><ul className="divide-y divide-line">{alerts.map(([n, label, to, tone]) => { const Icon = n === 0 ? CheckCircle2 : tone === "error" ? XCircle : AlertTriangle; return <li key={label}><Link to={to} className={`flex min-h-12 items-center gap-3 px-4 hover:bg-page -outline-offset-2 ${n === 0 || tone === "plain" ? "text-muted" : tone === "error" ? "text-error" : "text-warn"}`}><Icon size={20} aria-hidden /><span className="flex-1">{label}</span><span className="text-lg font-bold tabular-nums">{n}</span></Link></li>; })}</ul></section>
      <div className="grid gap-4 md:grid-cols-2"><section aria-labelledby="today" className="card p-4"><h2 id="today" className="mb-2 text-lg font-semibold">{t("Today")}</h2><dl className="grid grid-cols-[1fr_auto] gap-y-2">
        <dt>{t("Bills")}</dt><dd className="num font-semibold">{d.billsToday}</dd>{d.salesTodayPaisa !== undefined && <><dt>{t("Sales after returns")}</dt><dd className="num font-semibold"><Money paisa={d.salesTodayPaisa} /></dd><dt>{t("Customers owe the shop")}</dt><dd className="num font-semibold"><Money paisa={d.udharoPaisa!} /></dd><dt>{t("The shop owes suppliers")}</dt><dd className="num font-semibold"><Money paisa={d.supplierDuePaisa!} /></dd></>}</dl></section>
      <section aria-labelledby="backup" className="card flex flex-col gap-3 p-4"><h2 id="backup" className="text-lg font-semibold">{t("Backup")}</h2>{old ? <Notice tone="warn">{d.lastBackup ? t("The last backup is more than 2 days old.") : t("No backup has been made yet.")}</Notice> : null}{d.backupError && <Notice tone="error">{t("The last copy to your backup folder failed. Check that the drive is connected.")}</Notice>}{d.lastBackup && <p>{t("Last backup")}: <TimeText at={d.lastBackup} /></p>}{me.can("backup") && <div><Button busy={backup.busy} onClick={() => backup.run(undefined)}>{t("Back up now")}</Button></div>}{backup.message}</section></div></>;
  }}</Loaded></Page>;
}

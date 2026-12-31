import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, LayoutDashboard, Menu, Package, ReceiptText, ShoppingCart, Truck, UserRound, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, Route, Routes, useLocation } from "react-router";
import icon from "./assets/arogya-logo-icon.svg";
import wordmark from "./assets/arogya-logo-text.svg";
import { events, get, post, setCsrf, type Me } from "./api.ts";
import { ERRORS } from "./errors.ts";
import { LangContext, msg, useT, type Lang } from "./i18n.ts";
import { Lock, Login, Setup, useSignOut } from "./pages/Auth.tsx";
import { Bill, Bills } from "./pages/Bills.tsx";
import { Dashboard } from "./pages/Dashboard.tsx";
import { clearDraft, NewSale } from "./pages/NewSale.tsx";
import { NewPurchase, clearPurchaseDraft, PurchaseDetails, Purchases, Supplier, Suppliers } from "./pages/Purchases.tsx";
import { Closing, Reports } from "./pages/Reports.tsx";
import { Account, Settings } from "./pages/Settings.tsx";
import { Expiry, Medicine, Reorder, Stock } from "./pages/Stock.tsx";
import { Customer, Udharo } from "./pages/Udharo.tsx";
import { Empty, Loaded, MeContext, Notice, Page, ToastProvider, TextLink, useMe } from "./ui.tsx";

export function App() {
  const q = useQuery({ queryKey: ["me"], queryFn: () => get<Me>("/me") });
  const [guestLang, setGuestLang] = useState<Lang>("en"), last = useRef<Me | null>(null), client = useQueryClient();
  events.onSession = () => void client.invalidateQueries({ queryKey: ["me"] });
  if (q.data) setCsrf(q.data.csrf);
  const me = q.data, signedIn = me?.state === "ready" || me?.state === "locked";
  // Another person must not see the first person's unfinished work.
  if (me && last.current && (!signedIn || me.user.id !== last.current.user.id)) { clearDraft(); clearPurchaseDraft(); }
  last.current = signedIn ? me : null;
  const lang = signedIn ? me.user.lang : guestLang;
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return <LangContext value={lang}><ToastProvider><Loaded q={q}>{(d) =>
    d.state === "setup" ? <Setup lang={lang} setLang={setGuestLang} /> : d.state === "login" ? <Login lang={lang} setLang={setGuestLang} shopName={d.shopName ?? ""} />
      : <MeContext value={d}>{d.state === "locked" && <Lock />}<div inert={d.state === "locked"}><Shell /></div></MeContext>}</Loaded></ToastProvider></LangContext>;
}

const NAV: { to: string; label: string; icon: LucideIcon; phone?: boolean; match: string[] }[] = [
  { to: "/", label: msg("Dashboard"), icon: LayoutDashboard, phone: true, match: [] },
  { to: "/sale", label: msg("New Sale"), icon: ShoppingCart, phone: true, match: ["/sale", "/bills"] },
  { to: "/stock", label: msg("Stock"), icon: Package, phone: true, match: ["/stock"] },
  { to: "/purchases", label: msg("Purchases"), icon: Truck, match: ["/purchases"] },
  { to: "/udharo", label: msg("Credit (Udharo)"), icon: UserRound, phone: true, match: ["/udharo"] },
  { to: "/reports", label: msg("Reports"), icon: BarChart3, match: ["/reports"] },
];

function useIdleLock() {
  const { config, state } = useMe();
  useEffect(() => {
    if (state !== "ready") return;
    let active = Date.now();
    const touch = () => { active = Date.now(); if (active - events.lastRequest > 60_000) { events.lastRequest = active; void get("/me").catch(() => {}); } };
    const names = ["keydown", "pointerdown", "pointermove", "wheel"] as const;
    names.forEach((n) => addEventListener(n, touch, { passive: true }));
    const timer = setInterval(() => { if (Date.now() - active > config.limits.idleMinutes * 60_000) { active = Date.now(); void post("/lock").finally(() => events.onSession()); } }, 5_000);
    return () => { clearInterval(timer); names.forEach((n) => removeEventListener(n, touch)); };
  }, [config.limits.idleMinutes, state]);
}

function Shell() {
  const t = useT(), { pathname } = useLocation(), me = useMe(), main = useRef<HTMLElement>(null), first = useRef(true);
  useIdleLock();
  useEffect(() => { if (first.current) { first.current = false; return; } window.scrollTo(0, 0); if (!main.current?.contains(document.activeElement)) main.current?.focus(); }, [pathname]);
  const active = (n: (typeof NAV)[number]) => (n.to === "/" ? pathname === "/" : n.match.some((m) => pathname === m || pathname.startsWith(m + "/")));
  return <div className="flex min-h-dvh flex-col">
    <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">{t("Skip to content")}</a>
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-white px-4">
      <Link to="/" aria-label={t("Arogya, go to dashboard")} className="flex items-center gap-2"><img src={icon} alt="" className="h-8 w-auto" /><img src={wordmark} alt="" className="hidden h-7 w-auto md:block" /></Link>
      <p className="min-w-0 truncate text-sm font-semibold text-muted">{me.config.shop.name}</p><UserMenu />
    </header>
    <div className="flex flex-1">
      <nav aria-label={t("Main menu")} className="sticky top-14 hidden h-[calc(100dvh-56px)] w-18 shrink-0 flex-col gap-1 border-r border-line bg-white p-2 md:flex lg:w-52">
        {NAV.map((n) => <Link key={n.to} to={n.to} aria-current={active(n) ? "page" : undefined} title={t(n.label)} className={`flex min-h-11 items-center justify-center gap-3 rounded-control px-3 font-semibold lg:justify-start ${active(n) ? "bg-primary-soft text-primary" : "text-ink hover:bg-page"}`}><n.icon size={20} aria-hidden /><span className="sr-only lg:not-sr-only">{t(n.label)}</span></Link>)}
      </nav>
      <main id="main" ref={main} tabIndex={-1} className="min-w-0 flex-1 pb-20 outline-none md:pb-6">
        {me.licence !== "valid" && me.licence !== "not_enforced" && <div className="px-4 pt-4 lg:px-6"><Notice tone="error" action={me.can("licence") && <TextLink to="/settings/licence">{t("Add licence")}</TextLink>}>{t(ERRORS["licence_" + me.licence]!)}</Notice></div>}
        <Routes>
          <Route index element={<Dashboard />} /><Route path="sale" element={<NewSale />} /><Route path="bills" element={<Bills />} /><Route path="bills/:id" element={<Bill />} />
          <Route path="stock" element={<Stock />} /><Route path="stock/expiry" element={<Expiry />} /><Route path="stock/reorder" element={<Reorder />} /><Route path="stock/:id" element={<Medicine />} />
          <Route path="purchases" element={<Purchases />} /><Route path="purchases/new" element={<NewPurchase />} /><Route path="purchases/suppliers" element={<Suppliers />} /><Route path="purchases/:id" element={<PurchaseDetails />} />
          {me.can("supplier.manage") && <Route path="purchases/suppliers/:id" element={<Supplier />} />}
          <Route path="udharo" element={<Udharo />} /><Route path="udharo/:id" element={<Customer />} />
          <Route path="reports" element={me.can("report") ? <Reports /> : <Closing />} /><Route path="reports/closing" element={<Closing />} />{me.can("report") && <Route path="reports/:name" element={<Reports />} />}
          <Route path="account" element={<Account />} />{me.can("settings") && <Route path="settings/:tab?" element={<Settings />} />}
          <Route path="more" element={<More />} /><Route path="*" element={<Page title={t("Page not found")}><Empty action={<TextLink to="/">{t("Go to dashboard")}</TextLink>}>{t("There is nothing at this address.")}</Empty></Page>} />
        </Routes>
      </main>
    </div>
    <nav aria-label={t("Main menu")} className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-white md:hidden">
      {[...NAV.filter((n) => n.phone), { to: "/more", label: msg("More"), icon: Menu, match: ["/more", "/purchases", "/reports"] }].map((n) => <Link key={n.to} to={n.to} aria-current={active(n) ? "page" : undefined} className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-0.5 text-center text-[12px] leading-4 font-semibold -outline-offset-2 ${active(n) ? "text-primary shadow-[inset_0_2px_0_var(--color-primary)]" : "text-muted"}`}><n.icon size={20} aria-hidden />{t(n.label)}</Link>)}
    </nav>
  </div>;
}

function More() {
  const t = useT();
  return <Page title={t("More")}><div className="card divide-y divide-line">{[...NAV.filter((n) => !n.phone), { to: "/bills", label: msg("Sales and bills"), icon: ReceiptText }].map((n) => <Link key={n.to} to={n.to} className="flex min-h-14 items-center gap-3 px-4 font-semibold"><n.icon size={20} aria-hidden />{t(n.label)}</Link>)}</div></Page>;
}

function UserMenu() {
  const t = useT(), me = useMe(), signOut = useSignOut(), ref = useRef<HTMLDetailsElement>(null), { pathname } = useLocation();
  const close = () => ref.current?.removeAttribute("open");
  useEffect(close, [pathname]);
  useEffect(() => { const f = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); }; addEventListener("pointerdown", f); return () => removeEventListener("pointerdown", f); }, []);
  const lock = async () => { close(); await post("/lock").catch(() => {}); events.onSession(); };
  const item = "flex min-h-11 w-full items-center px-4 text-left font-semibold hover:bg-page -outline-offset-2";
  return <details ref={ref} className="relative" onKeyDown={(e) => { if (e.key === "Escape") { close(); ref.current?.querySelector("summary")?.focus(); } }}>
    <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-control px-2 font-semibold hover:bg-page"><UserRound size={20} aria-hidden /><span className="max-w-32 truncate">{me.user.name}</span></summary>
    <div className="absolute right-0 mt-1 w-56 rounded-card border border-line bg-white py-1 shadow-float"><Link to="/account" className={item}>{t("My account")}</Link>{me.can("settings") && <Link to="/settings" className={item}>{t("Settings")}</Link>}<button type="button" className={item} onClick={lock}>{t("Lock screen")}</button><button type="button" className={item} onClick={() => { close(); void signOut(); }}>{t("Log out")}</button></div>
  </details>;
}

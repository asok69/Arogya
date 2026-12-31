import { useCallback, useContext } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { formatBs, kathmanduTime } from "@shared/dates.ts";
import { formatRs, paisaToText } from "@shared/money.ts";
import type { SaleHead } from "../../server/src/services/sales.ts";
import { get, type Me } from "./api.ts";
import logo from "./assets/arogya-logo-black.svg";
import { LangContext, translate, type Lang } from "./i18n.ts";
import { useMe } from "./ui.tsx";

export interface BillItem { id: number; medicineName: string; qtyUnits: number; unitsPerPack: number; mrpPackPaisa: number; pricePackPaisa: number; grossPaisa: number; netPaisa: number; costPaisa?: number; batchNo: string; expiryDate: string; prescriber: string | null; prescriptionDate: string | null; returnedUnits: number }
export interface BillData { sale: SaleHead; items: BillItem[]; payments: { method: "cash" | "esewa" | "khalti"; amountPaisa: number }[]; returns: { id: number; createdAt: string; reason: string; totalPaisa: number; refundUdharoPaisa: number; refundPaidPaisa: number; refundMethod: string; userName: string }[]; balancePaisa: number | null; returnUntil: string; today: string }
export const billNo = (s: { fiscalYear: string; billSeq: number }) => `${s.fiscalYear}-${String(s.billSeq).padStart(6, "0")}`;
export const METHOD = { cash: "Cash", esewa: "eSewa", khalti: "Khalti", bank: "Bank", udharo: "Credit (Udharo)" } as const;

function Receipt({ b, config, logo: shopLogo, lang }: { b: BillData; config: Me["config"]; logo: string | null; lang: Lang }) {
  const t = (s: string, p?: Record<string, string | number>) => translate(lang, s, p), { shop, receipt } = config, s = b.sale;
  const row = (l: string, v: string, bold = false) => <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontWeight: bold ? 700 : 400 }}><span>{l}</span><span>{v}</span></div>;
  const line = <hr style={{ border: 0, borderTop: "1px dashed #000", margin: "6px 0" }} />;
  return <div style={{ fontSize: receipt.paper === "58mm" ? 10 : 11.5, lineHeight: 1.4 }}>
    <style>{`@page { size: ${receipt.paper === "A5" ? "A5" : `${receipt.paper} auto`}; margin: ${receipt.paper === "A5" ? "10mm" : "3mm"}; }`}</style>
    <div style={{ textAlign: "center" }}>{shopLogo && <img src={"/api/logo?v=" + shopLogo} alt="" style={{ display: "block", maxHeight: receipt.paper === "A5" ? 80 : 60, maxWidth: "70%", margin: "0 auto 4px" }} />}<div style={{ fontSize: "1.45em", fontWeight: 700 }}>{shop.name}</div>{shop.address && <div>{shop.address}</div>}{shop.phone && <div>{t("Phone")}: {shop.phone}</div>}{shop.pan && <div>PAN: {shop.pan}</div>}{shop.registrationNo && <div>{t("Registration no.")}: {shop.registrationNo}</div>}
      {receipt.internalNotice && <div style={{ fontWeight: 700, marginTop: 4 }}>{t("Internal record, not a tax invoice")}</div>}{s.voidedAt && <div style={{ fontWeight: 700, border: "2px solid #000", margin: "4px 0" }}>{t("VOID")}</div>}</div>{line}
    {row(t("Bill no."), billNo(s))}{row(t("Date"), `${formatBs(s.businessDate, lang)} ${kathmanduTime(s.createdAt)}`)}{row("AD", s.businessDate)}{s.customerName && row(t("Customer"), s.customerName)}{line}
    {b.items.map((i) => { const packs = i.qtyUnits % i.unitsPerPack === 0, perPack = i.unitsPerPack > 1; return <div key={i.id} style={{ marginBottom: 4, breakInside: "avoid" }}><div style={{ fontWeight: 600 }}>{i.medicineName}</div>
      {row(perPack ? (packs ? (i.qtyUnits === i.unitsPerPack ? t("1 pack × {rate}", { rate: paisaToText(i.pricePackPaisa) }) : t("{n} packs × {rate}", { n: i.qtyUnits / i.unitsPerPack, rate: paisaToText(i.pricePackPaisa) })) : t("{n} units, {rate} per pack of {size}", { n: i.qtyUnits, rate: paisaToText(i.pricePackPaisa), size: i.unitsPerPack })) : `${i.qtyUnits} × ${paisaToText(i.pricePackPaisa)}`, paisaToText(i.grossPaisa))}<div style={{ fontSize: "0.88em" }}>{t("Batch")} {i.batchNo}, {t("expiry")} {i.expiryDate.slice(5, 7)}/{i.expiryDate.slice(0, 4)}</div></div>; })}{line}
    {(s.discountPaisa > 0 || s.roundingPaisa > 0) && row(t("Before discount"), formatRs(s.grossPaisa))}{s.discountPaisa > 0 && row(t("Discount"), formatRs(-s.discountPaisa))}{s.roundingPaisa > 0 && row(t("Rounding"), formatRs(-s.roundingPaisa))}<div style={{ fontSize: "1.2em" }}>{row(t("Total"), formatRs(s.totalPaisa), true)}</div>
    {b.payments.map((p, i) => <div key={i}>{row(t(METHOD[p.method]), formatRs(p.amountPaisa))}</div>)}{s.creditPaisa > 0 && row(t("Credit (Udharo)"), formatRs(s.creditPaisa))}{b.balancePaisa !== null && row(t("Balance now"), formatRs(b.balancePaisa), true)}{s.returnedPaisa > 0 && row(t("Returned"), formatRs(-s.returnedPaisa))}{line}
    <div style={{ textAlign: "center" }}>{receipt.footer && <div>{receipt.footer}</div>}<div>{t("Served by {name}", { name: s.userName })}</div><img src={logo} alt="Arogya" style={{ height: 18, margin: "6px auto 0" }} /></div></div>;
}

let root: ReturnType<typeof createRoot> | undefined;
export function usePrintBill() {
  const { config, logo: shopLogo } = useMe(), lang = useContext(LangContext);
  return useCallback(async (id: number) => {
    const b = await get<BillData>("/sales/" + id), box = document.getElementById("print")!;
    root ??= createRoot(box);
    flushSync(() => root!.render(<Receipt b={b} config={config} logo={shopLogo} lang={lang} />));
    await Promise.all([...box.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
    window.print();
  }, [config, shopLogo, lang]);
}

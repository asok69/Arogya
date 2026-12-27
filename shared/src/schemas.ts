import { z } from "zod";
import { isDate, parseExpiry } from "./dates.ts";

// Zod can build its checks with eval, which the page security policy blocks.
z.config({ jitless: true });

const text = (max = 120) => z.string().trim().max(max);
const need = (max = 120) => z.string().trim().min(1, "required").max(max);
const paisa = z.number().int().min(0).max(100_000_000_000);
const units = z.number().int().min(1, "min_one").max(10_000_000);
const id = z.number().int().positive();
export const dateText = z.string().refine(isDate, "date");
const key = z.string().min(8).max(64);
export const payMethod = z.enum(["cash", "esewa", "khalti"]);
export type PayMethod = z.infer<typeof payMethod>;
export const supplierPayMethod = z.enum(["cash", "esewa", "khalti", "bank"]);

export const username = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/, "username");
export const password = z.string().min(8, "password_short").max(200);
export const loginInput = z.object({ username: need(30).toLowerCase(), password: z.string().min(1, "required").max(200) });
export const setupInput = z.object({ name: need(60), username, password });
export const recoverInput = z.object({ username: need(30).toLowerCase(), code: need(40), password });
export const passwordInput = z.object({ current: z.string().min(1, "required").max(200), password });
export const userInput = z.object({ name: need(60), username, password, role: z.enum(["owner", "staff"]) });
export const userEdit = z.object({ name: need(60), role: z.enum(["owner", "staff"]), isActive: z.boolean(), password: password.optional() });

export const medicineInput = z.object({
  brandName: need(), genericName: text().default(""), strength: text(40).default(""), form: text(40).default(""),
  manufacturer: text().default(""), category: text(60).default(""), shelfLocation: text(40).default(""),
  barcode: text(60).nullable().default(null).transform((v) => v || null),
  unitsPerPack: units.max(10_000), reorderLevelUnits: z.number().int().min(0).max(10_000_000).default(0),
  prescriptionRequired: z.boolean().default(false), isActive: z.boolean().default(true),
});
export type MedicineInput = z.infer<typeof medicineInput>;
export const batchPriceInput = z.object({ mrpPackPaisa: paisa.min(1, "min_one"), sellPackPaisa: paisa.min(1, "min_one") })
  .refine((v) => v.sellPackPaisa <= v.mrpPackPaisa, { path: ["sellPackPaisa"], message: "above_mrp" });

export const supplierInput = z.object({ name: need(), phone: text(30).default(""), address: text(200).default(""), pan: text(20).default(""), isActive: z.boolean().default(true) });
export const openingInput = z.object({ amountPaisa: paisa });
export const customerInput = z.object({ name: need(), phone: text(30).default(""), address: text(200).default(""), isActive: z.boolean().default(true) });

const expiry = z.string().transform((v, ctx) => {
  const d = parseExpiry(v);
  if (!d) { ctx.addIssue({ code: "custom", message: "expiry" }); return z.NEVER; }
  return d;
});
export const purchaseInput = z.object({
  idempotencyKey: key, supplierId: id, supplierBillNo: need(60), billDate: dateText,
  items: z.array(z.object({
    medicineId: id, batchNo: need(40), expiry, packs: z.number().int().min(0).max(1_000_000), freePacks: z.number().int().min(0).max(1_000_000).default(0),
    ratePackPaisa: paisa, mrpPackPaisa: paisa.min(1, "min_one"),
  }).refine((i) => i.packs + i.freePacks > 0, { path: ["packs"], message: "min_one" })).min(1, "no_items").max(300),
  discountPaisa: paisa.default(0), otherChargesPaisa: paisa.default(0), expectedTotalPaisa: paisa,
  paidPaisa: paisa.default(0), payMethod: supplierPayMethod.default("cash"), fromDrawer: z.boolean().default(false), confirmDuplicate: z.boolean().default(false),
});
export type PurchaseInput = z.input<typeof purchaseInput>;
export const reasonInput = z.object({ reason: need(300) });
export const supplierPaymentInput = z.object({ idempotencyKey: key, amountPaisa: paisa.min(1, "min_one"), method: supplierPayMethod, fromDrawer: z.boolean().default(false), note: text(200).default("") });
export const supplierReturnInput = z.object({
  idempotencyKey: key, supplierId: id, reason: need(300),
  items: z.array(z.object({ batchId: id, units, creditPaisa: paisa })).min(1, "no_items").max(300),
});
export const adjustInput = z.object({ batchId: id, type: z.enum(["adjustment", "disposal"]), units: z.number().int().refine((n) => n !== 0, "min_one"), reason: need(300) });

export const disposeInput = z.object({ reason: need(300), items: z.array(z.object({ batchId: id, units })).min(1, "no_items").max(300) });

export const saleLine = z.object({
  medicineId: id, units, batchId: id.nullable().default(null),
  prescription: z.object({ seen: z.literal(true), prescriber: need(), date: dateText }).nullable().default(null),
});
export const quoteInput = z.object({ items: z.array(saleLine).max(200), discountPaisa: paisa.default(0) });
export type QuoteInput = z.input<typeof quoteInput>;
export const saleInput = quoteInput.extend({
  idempotencyKey: key, items: z.array(saleLine).min(1, "no_items").max(200), customerId: id.nullable().default(null),
  payments: z.array(z.object({ method: payMethod, amountPaisa: paisa.min(1) })).max(5).default([]), expectedTotalPaisa: paisa,
});
export type SaleInput = z.input<typeof saleInput>;
export const returnInput = z.object({
  idempotencyKey: key, reason: need(300), refundMethod: payMethod,
  items: z.array(z.object({ saleItemId: id, units, condition: z.enum(["sellable", "damaged"]) })).min(1, "no_items"),
});
export const customerPaymentInput = z.object({ idempotencyKey: key, amountPaisa: paisa.min(1, "min_one"), method: payMethod, note: text(200).default("") });
export const cashInput = z.object({ idempotencyKey: key, direction: z.enum(["in", "out"]), amountPaisa: paisa.min(1, "min_one"), reason: need(200) });
export const closingInput = z.object({ countedCashPaisa: paisa, expectedCashPaisa: z.number().int(), note: text(300).default("") });

export const configSchema = z.object({
  shop: z.object({
    name: text().default(""), address: text(200).default(""), phone: text(60).default(""), pan: text(20).default(""),
    registrationNo: text(60).default(""), registrationExpiry: z.union([dateText, z.literal("")]).default(""),
  }).prefault({}),
  limits: z.object({
    staffDiscountPercent: z.number().min(0).max(100).default(5), returnDays: z.number().int().min(0).max(365).default(7),
    idleMinutes: z.number().int().min(1).max(240).default(10),
  }).prefault({}),
  alerts: z.object({ expiryDays: z.tuple([z.number().int().min(1), z.number().int().min(1), z.number().int().min(1).max(730)]).default([30, 60, 90]) })
    .refine((v) => v.expiryDays[0] < v.expiryDays[1] && v.expiryDays[1] < v.expiryDays[2], { path: ["expiryDays"], message: "alert_order" }).prefault({}),
  receipt: z.object({
    paper: z.enum(["58mm", "80mm", "A5"]).default("80mm"), internalNotice: z.boolean().default(true),
    roundToRupee: z.boolean().default(false), footer: text(200).default(""),
  }).prefault({}),
  backup: z.object({ folder: text(400).default("") }).prefault({}),
});
export type Config = z.infer<typeof configSchema>;
export const defaultConfig = (): Config => configSchema.parse({});
export const backupPasswordInput = z.object({ password: z.string().min(8, "password_short").max(200).nullable() });

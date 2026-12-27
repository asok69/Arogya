import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";

const id = () => integer().primaryKey({ autoIncrement: true });
const paisa = () => integer().notNull();
const bool = (d: boolean) => integer({ mode: "boolean" }).notNull().default(d);
const createdAt = () => text().notNull();
const createdBy = () => integer().notNull().references((): AnySQLiteColumn => users.id);
/** A request fingerprint is kept with the key, so a reused key with different contents is refused. */
const idem = () => ({ idempotencyKey: text().notNull().unique(), requestHash: text().notNull() });
const voidable = () => ({ voidedAt: text(), voidedBy: integer().references((): AnySQLiteColumn => users.id), voidReason: text() });

export const users = sqliteTable("users", {
  id: id(), name: text().notNull(), username: text().notNull().unique(), role: text({ enum: ["owner", "staff"] }).notNull(),
  passwordHash: text().notNull(), recoveryCodeHash: text(), lang: text({ enum: ["en", "ne"] }).notNull().default("en"),
  isActive: bool(true), createdAt: createdAt(),
}, (t) => [check("users_role", sql`${t.role} in ('owner','staff')`)]);

export const sessions = sqliteTable("sessions", {
  tokenHash: text().primaryKey(), userId: integer().notNull().references(() => users.id), csrfToken: text().notNull(),
  createdAt: createdAt(), lastSeenAt: integer().notNull(), lockedAt: integer(),
});

export const medicines = sqliteTable("medicines", {
  id: id(), brandName: text().notNull(), genericName: text().notNull(), strength: text().notNull(), form: text().notNull(),
  manufacturer: text().notNull(), category: text().notNull(), shelfLocation: text().notNull(), barcode: text().unique(),
  unitsPerPack: integer().notNull(), reorderLevelUnits: integer().notNull(), prescriptionRequired: bool(false), isActive: bool(true),
  searchText: text().notNull(), createdAt: createdAt(),
}, (t) => [
  check("medicines_pack", sql`${t.unitsPerPack} > 0`),
  uniqueIndex("medicines_identity").on(sql`lower(brand_name)`, sql`lower(strength)`, sql`lower(form)`, sql`lower(manufacturer)`),
  index("medicines_generic").on(t.genericName),
]);

export const suppliers = sqliteTable("suppliers", {
  id: id(), name: text().notNull().unique(), phone: text().notNull(), address: text().notNull(), pan: text().notNull(),
  openingDuePaisa: integer().notNull().default(0), isActive: bool(true), createdAt: createdAt(),
});

export const purchases = sqliteTable("purchases", {
  id: id(), supplierId: integer().notNull().references(() => suppliers.id), supplierBillNo: text().notNull(), billDate: text().notNull(),
  discountPaisa: paisa(), otherChargesPaisa: paisa(), totalPaisa: paisa(), ...voidable(), ...idem(), createdAt: createdAt(), createdBy: createdBy(),
}, (t) => [index("purchases_supplier").on(t.supplierId, t.supplierBillNo), index("purchases_date").on(t.billDate)]);

export const purchaseItems = sqliteTable("purchase_items", {
  id: id(), purchaseId: integer().notNull().references(() => purchases.id), medicineId: integer().notNull().references(() => medicines.id),
  paidUnits: integer().notNull(), freeUnits: integer().notNull(), ratePackPaisa: paisa(), lineTotalPaisa: paisa(),
}, (t) => [index("purchase_items_purchase").on(t.purchaseId)]);

export const batches = sqliteTable("batches", {
  id: id(), medicineId: integer().notNull().references(() => medicines.id), supplierId: integer().references(() => suppliers.id),
  purchaseItemId: integer().unique().references(() => purchaseItems.id), batchNo: text().notNull(), expiryDate: text().notNull(),
  unitsPerPack: integer().notNull(), mrpPackPaisa: paisa(), sellPackPaisa: paisa(), unitsReceived: integer().notNull(),
  costTotalPaisa: paisa(), qtyOnHand: integer().notNull().default(0), createdAt: createdAt(),
}, (t) => [
  index("batches_medicine_expiry").on(t.medicineId, t.expiryDate), index("batches_expiry").on(t.expiryDate),
  check("batches_never_negative", sql`${t.qtyOnHand} >= 0`), check("batches_below_mrp", sql`${t.sellPackPaisa} <= ${t.mrpPackPaisa}`),
  check("batches_pack", sql`${t.unitsPerPack} > 0`),
]);

export const stockMovements = sqliteTable("stock_movements", {
  id: id(), batchId: integer().notNull().references(() => batches.id), qtyUnits: integer().notNull(),
  type: text({ enum: ["opening", "purchase", "purchase_void", "sale", "sale_void", "return_in", "damaged_out", "supplier_return", "disposal", "adjustment"] }).notNull(),
  refType: text().notNull(), refId: integer(), reason: text(), createdAt: createdAt(), userId: integer().notNull().references(() => users.id),
}, (t) => [index("stock_movements_batch").on(t.batchId), check("stock_movements_not_zero", sql`${t.qtyUnits} <> 0`)]);

export const supplierPayments = sqliteTable("supplier_payments", {
  id: id(), supplierId: integer().notNull().references(() => suppliers.id), purchaseId: integer().references(() => purchases.id),
  method: text().notNull(), fromDrawer: bool(false), amountPaisa: paisa(), note: text().notNull(), ...voidable(), ...idem(), createdAt: createdAt(), createdBy: createdBy(),
}, (t) => [index("supplier_payments_supplier").on(t.supplierId)]);

export const supplierReturns = sqliteTable("supplier_returns", {
  id: id(), supplierId: integer().notNull().references(() => suppliers.id), creditPaisa: paisa(), reason: text().notNull(), ...idem(), createdAt: createdAt(), createdBy: createdBy(),
}, (t) => [index("supplier_returns_supplier").on(t.supplierId)]);
export const supplierReturnItems = sqliteTable("supplier_return_items", {
  id: id(), supplierReturnId: integer().notNull().references(() => supplierReturns.id), batchId: integer().notNull().references(() => batches.id),
  qtyUnits: integer().notNull(), creditPaisa: paisa(),
}, (t) => [index("supplier_return_items_return").on(t.supplierReturnId)]);

export const customers = sqliteTable("customers", {
  id: id(), name: text().notNull(), phone: text().notNull(), address: text().notNull(), openingBalancePaisa: integer().notNull().default(0),
  isActive: bool(true), createdAt: createdAt(),
}, (t) => [index("customers_name").on(t.name)]);

export const sales = sqliteTable("sales", {
  id: id(), fiscalYear: text().notNull(), billSeq: integer().notNull(), businessDate: text().notNull(),
  customerId: integer().references(() => customers.id), grossPaisa: paisa(), discountPaisa: paisa(), roundingPaisa: paisa(), totalPaisa: paisa(), creditPaisa: paisa(),
  ...voidable(), ...idem(), createdAt: createdAt(), createdBy: createdBy(),
}, (t) => [
  uniqueIndex("sales_bill_no").on(t.fiscalYear, t.billSeq), index("sales_date").on(t.businessDate), index("sales_customer").on(t.customerId),
  check("sales_credit_customer", sql`${t.creditPaisa} = 0 or ${t.customerId} is not null`),
]);
export const saleItems = sqliteTable("sale_items", {
  id: id(), saleId: integer().notNull().references(() => sales.id), medicineId: integer().notNull().references(() => medicines.id),
  batchId: integer().notNull().references(() => batches.id), medicineName: text().notNull(), qtyUnits: integer().notNull(), unitsPerPack: integer().notNull(),
  mrpPackPaisa: paisa(), pricePackPaisa: paisa(), grossPaisa: paisa(), netPaisa: paisa(), costPaisa: paisa(),
  prescriber: text(), prescriptionDate: text(),
}, (t) => [index("sale_items_sale").on(t.saleId), index("sale_items_batch").on(t.batchId)]);
export const salePayments = sqliteTable("sale_payments", {
  id: id(), saleId: integer().notNull().references(() => sales.id), method: text({ enum: ["cash", "esewa", "khalti"] }).notNull(), amountPaisa: paisa(),
}, (t) => [index("sale_payments_sale").on(t.saleId)]);

export const returns = sqliteTable("returns", {
  id: id(), saleId: integer().notNull().references(() => sales.id), reason: text().notNull(), totalPaisa: paisa(), refundUdharoPaisa: paisa(), refundPaidPaisa: paisa(),
  refundMethod: text().notNull(), businessDate: text().notNull(), ...idem(), createdAt: createdAt(), createdBy: createdBy(),
}, (t) => [index("returns_sale").on(t.saleId), index("returns_date").on(t.businessDate)]);
export const returnItems = sqliteTable("return_items", {
  id: id(), returnId: integer().notNull().references(() => returns.id), saleItemId: integer().notNull().references(() => saleItems.id),
  qtyUnits: integer().notNull(), refundPaisa: paisa(), costPaisa: paisa(), condition: text({ enum: ["sellable", "damaged"] }).notNull(),
}, (t) => [index("return_items_return").on(t.returnId), index("return_items_sale_item").on(t.saleItemId)]);

export const customerPayments = sqliteTable("customer_payments", {
  id: id(), customerId: integer().notNull().references(() => customers.id), method: text().notNull(), amountPaisa: paisa(), note: text().notNull(),
  businessDate: text().notNull(), ...voidable(), ...idem(), createdAt: createdAt(), createdBy: createdBy(),
}, (t) => [index("customer_payments_customer").on(t.customerId)]);

export const dailyClosings = sqliteTable("daily_closings", {
  id: id(), businessDate: text().notNull(), openingCashPaisa: integer().notNull(), expectedCashPaisa: integer().notNull(), countedCashPaisa: integer().notNull(),
  esewaPaisa: integer().notNull(), khaltiPaisa: integer().notNull(), note: text().notNull(), createdAt: createdAt(), createdBy: createdBy(),
});
/** Every payment in or out, by method. A row belongs to the closing that counted it. */
export const cashMovements = sqliteTable("cash_movements", {
  id: id(), closingId: integer().references(() => dailyClosings.id), method: text({ enum: ["cash", "esewa", "khalti"] }).notNull(),
  type: text({ enum: ["sale", "sale_void", "return", "customer_payment", "customer_payment_void", "supplier_payment", "supplier_payment_void", "manual"] }).notNull(),
  amountPaisa: integer().notNull(), refId: integer(), reason: text(), idempotencyKey: text().unique(), createdAt: createdAt(), createdBy: createdBy(),
}, (t) => [index("cash_movements_closing").on(t.closingId)]);

export const auditLog = sqliteTable("audit_log", {
  id: id(), userId: integer().references(() => users.id), action: text().notNull(), entity: text().notNull(), entityId: integer(),
  beforeJson: text(), afterJson: text(), createdAt: createdAt(),
}, (t) => [index("audit_log_date").on(t.createdAt)]);
export const settings = sqliteTable("settings", { key: text().primaryKey(), valueJson: text().notNull() });

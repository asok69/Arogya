import { z } from "zod";
import * as S from "@shared/schemas.ts";
import { addDays, formatBs } from "@shared/dates.ts";
import { AppError } from "../errors.ts";
import { COOKIE, type Route } from "../app.ts";
import * as auth from "../services/auth.ts";
import * as backup from "../services/backup.ts";
import { confirmClock, getConfig, getLogo, saveConfig, setLogo } from "../services/common.ts";
import * as cust from "../services/customers.ts";
import { installLicence, licenceStatus, requireLicence, shopName } from "../services/licence.ts";
import * as buy from "../services/purchases.ts";
import { say as translate, toCsvFile, toPdf, toXlsx } from "../services/files.ts";
import { dashboard, LISTS, REPORT_TITLES, runReport } from "../services/reports.ts";
import * as sell from "../services/sales.ts";
import * as stock from "../services/stock.ts";
import * as transfer from "../services/transfer.ts";
import type { FastifyReply } from "fastify";

const search = z.object({ q: z.string().max(100).default(""), offset: z.coerce.number().int().min(0).default(0) });
const word = z.string().max(100).optional(), day = z.union([S.dateText, z.literal("")]).optional();
const filters = search.extend({ from: day, to: day, show: word, sort: word, status: word, pay: word, category: word, supplier: word, limit: z.coerce.number().int().min(1).max(50).default(50) });
const cookieOptions = { path: "/", httpOnly: true, sameSite: "strict", maxAge: 12 * 3600 } as const;
const csv = (reply: FastifyReply, name: string, text: string) => reply.type("text/csv; charset=utf-8").header("content-disposition", `attachment; filename="${name}.csv"`).send(text);
const MB = 1024 * 1024;

/** Every address in the API. Each one states who may use it. */
export function registerRoutes(route: Route, key: string | null) {
  // --- Login ---
  route("GET", "/me", "public", ({ s, session }) => {
    if (!auth.hasOwner(s)) return { state: "setup" };
    if (!session) return { state: "login", shopName: shopName(s, key) };
    const cfg = getConfig(s);
    return { state: session.locked ? "locked" : "ready", csrf: session.csrfToken, user: session.user, today: s.today(), config: { ...cfg, shop: { ...cfg.shop, name: shopName(s, key) }, backup: { folder: "" } }, licence: licenceStatus(s, key).state, logo: getLogo(s)?.version ?? null };
  });
  route("POST", "/setup", "public", async ({ s, body, reply }) => {
    const r = await auth.setupOwner(s, body); reply.setCookie(COOKIE, r.token, cookieOptions); return { recoveryCode: r.recoveryCode };
  }, { body: S.setupInput });
  route("POST", "/setup/restore", "public", ({ s, req }) => {
    if (auth.hasOwner(s)) throw new AppError("already_set_up", 403);
    backup.restore(s, null, asBuffer(req.body), restorePassword(req.headers["x-backup-password"]));
  }, { bodyLimit: 500 * MB });
  route("POST", "/login", "public", async ({ s, body, reply }) => { reply.setCookie(COOKIE, await auth.login(s, body.username, body.password), cookieOptions); }, { body: S.loginInput });
  route("POST", "/recover", "public", ({ s, body }) => auth.recover(s, body), { body: S.recoverInput });
  route("POST", "/logout", "locked", ({ s, session, reply }) => { auth.endSession(s, session.tokenHash); reply.clearCookie(COOKIE, { path: "/" }); });
  route("POST", "/lock", "locked", ({ s, session }) => auth.lockSession(s, session.tokenHash));
  route("POST", "/unlock", "locked", ({ s, session, body }) => auth.unlock(s, session, body.password), { body: z.object({ password: z.string().min(1, "required").max(200) }) });
  route("POST", "/account/password", "account", ({ s, session, body }) => auth.changePassword(s, session, body.current, body.password), { body: S.passwordInput });
  route("PUT", "/account/language", "account", ({ s, actor, body }) => { s.sqlite.prepare("update users set lang = ? where id = ?").run(body.lang, actor.id); }, { body: z.object({ lang: z.enum(["en", "ne"]) }) });
  route("POST", "/account/recovery-code", "users", ({ s, actor }) => auth.newOwnerCode(s, actor));

  route("GET", "/dashboard", "dashboard", ({ s, can }) => dashboard(s, can("report")));

  // --- Stock ---
  route("GET", "/medicines", "medicine.view", ({ s, query }) => (query.list ? stock.listMedicines(s, query as stock.StockFilter) : stock.searchMedicines(s, query.q, { offset: query.offset })), { query: filters.extend({ list: z.string().optional() }) });
  route("POST", "/medicines", "medicine.edit", ({ s, actor, body }) => stock.createMedicine(s, actor, body), { body: S.medicineInput });
  route("GET", "/medicines/:id", "medicine.view", ({ s, id, can }) => stock.medicineDetails(s, id, can("cost.view")));
  route("PUT", "/medicines/:id", "medicine.edit", ({ s, actor, id, body }) => stock.editMedicine(s, actor, id, body), { body: S.medicineInput });
  route("GET", "/medicines/:id/same-generic", "medicine.view", ({ s, id }) => stock.sameGeneric(s, id));
  route("PUT", "/batches/:id/price", "price.edit", ({ s, actor, id, body }) => stock.changeBatchPrice(s, actor, id, body), { body: S.batchPriceInput });
  route("POST", "/stock/adjust", "stock.adjust", ({ s, actor, body }) => stock.adjustStock(s, actor, body), { body: S.adjustInput });
  route("POST", "/stock/dispose", "stock.adjust", ({ s, actor, body }) => s.tx(() => body.items.forEach((i) => stock.adjustStock(s, actor, { ...i, type: "disposal", reason: body.reason }))), { body: S.disposeInput });
  route("GET", "/stock/expiry", "stock.view", ({ s, can }) => ({ today: s.today(), days: getConfig(s).alerts.expiryDays, rows: stock.expiryList(s, can("cost.view")) }));
  route("GET", "/stock/reorder", "stock.view", ({ s }) => stock.reorderList(s));

  // --- Purchases and suppliers ---
  route("GET", "/suppliers", "supplier.view", ({ s, can }) => buy.listSuppliers(s, can("supplier.manage")));
  route("POST", "/suppliers", "supplier.create", ({ s, actor, body }) => buy.createSupplier(s, actor, body), { body: S.supplierInput });
  route("PUT", "/suppliers/:id", "supplier.manage", ({ s, actor, id, body }) => buy.editSupplier(s, actor, id, body), { body: S.supplierInput });
  route("GET", "/suppliers/:id", "supplier.manage", ({ s, id }) => buy.supplierAccount(s, id));
  route("PUT", "/suppliers/:id/opening", "supplier.manage", ({ s, actor, id, body }) => buy.setSupplierOpening(s, actor, id, body.amountPaisa), { body: S.openingInput });
  route("POST", "/suppliers/:id/payments", "supplier.manage", ({ s, actor, id, body }) => buy.paySupplier(s, actor, id, body), { body: S.supplierPaymentInput });
  route("POST", "/supplier-payments/:id/void", "supplier.manage", ({ s, actor, id, body }) => buy.voidSupplierPayment(s, actor, id, body.reason), { body: S.reasonInput });
  route("POST", "/supplier-returns", "stock.adjust", ({ s, actor, body }) => buy.returnToSupplier(s, actor, body), { body: S.supplierReturnInput });
  route("GET", "/purchases", "purchase.view", ({ s, query, can }) => buy.listPurchases(s, can("cost.view"), { ...query, supplier: Number(query.supplier) || 0 } as buy.PurchaseFilter), { query: filters });
  route("POST", "/purchases", "purchase.create", ({ s, actor, body }) => { requireLicence(s, key); return buy.savePurchase(s, actor, body); }, { body: S.purchaseInput });
  route("GET", "/purchases/:id", "purchase.view", ({ s, id, can }) => buy.purchaseDetails(s, id, can("cost.view")));
  route("POST", "/purchases/:id/void", "purchase.void", ({ s, actor, id, body }) => buy.voidPurchase(s, actor, id, body.reason), { body: S.reasonInput });

  // --- Sales ---
  route("POST", "/quote", "sale", ({ s, actor, body }) => { const { costs: _c, ...q } = sell.quote(s, actor, body); return q; }, { body: S.quoteInput });
  route("POST", "/sales", "sale", ({ s, actor, body }) => { requireLicence(s, key); return sell.saveSale(s, actor, body); }, { body: S.saleInput });
  route("GET", "/sales", "sale.view", ({ s, query, can }) => { const { totalPaisa, ...r } = sell.listSales(s, query as sell.SaleFilter); return can("report") ? { ...r, totalPaisa } : r; }, { query: filters });
  route("GET", "/sales/:id", "sale.view", ({ s, id, can }) => sell.saleDetails(s, id, can("cost.view")));
  route("POST", "/sales/:id/void", "sale.void", ({ s, actor, id, body }) => sell.voidSale(s, actor, id, body.reason), { body: S.reasonInput });
  route("POST", "/sales/:id/returns", "return", ({ s, actor, id, body }) => sell.saveReturn(s, actor, id, body), { body: S.returnInput });

  // --- Credit (udharo) ---
  route("GET", "/customers", "customer", ({ s, query }) => cust.listCustomers(s, query.q, query.show, query.sort), { query: filters });
  route("GET", "/customers/summary", "customer", ({ s }) => cust.creditSummary(s));
  route("POST", "/customers", "customer", ({ s, actor, body }) => cust.createCustomer(s, actor, body), { body: S.customerInput });
  route("GET", "/customers/:id", "customer", ({ s, id }) => cust.customerStatement(s, id));
  route("PUT", "/customers/:id", "customer", ({ s, actor, id, body }) => cust.editCustomer(s, actor, id, body), { body: S.customerInput });
  route("PUT", "/customers/:id/opening", "customer.opening", ({ s, actor, id, body }) => cust.setCustomerOpening(s, actor, id, body.amountPaisa), { body: S.openingInput });
  route("POST", "/customers/:id/payments", "customer.pay", ({ s, actor, id, body }) => cust.takePayment(s, actor, id, body), { body: S.customerPaymentInput });
  route("POST", "/customer-payments/:id/void", "customer.voidPayment", ({ s, actor, id, body }) => cust.voidCustomerPayment(s, actor, id, body.reason), { body: S.reasonInput });

  // --- Closing and reports ---
  route("GET", "/closing", "closing", ({ s, can }) => ({ ...cust.drawer(s), manual: cust.manualCash(s), history: can("report") ? cust.listClosings(s) : [] }));
  route("POST", "/closing", "closing", ({ s, actor, body }) => cust.closeDay(s, actor, body), { body: S.closingInput });
  route("POST", "/cash", "cash", ({ s, actor, body }) => cust.recordCash(s, actor, body), { body: S.cashInput });
  const range = (s: Parameters<typeof runReport>[0], q: { from?: string | undefined; to?: string | undefined }) => {
    const to = q.to || s.today(), from = q.from || addDays(to, -29);
    if (from > to) throw new AppError("date_order", 400, {}, { from: "date_order" });
    return { from, to };
  };
  route("GET", "/reports/:name", "report", ({ s, req, query }) => { const { from, to } = range(s, query); return { ...runReport(s, (req.params as { name: string }).name, from, to), from, to }; }, { query: filters });
  // Any report or list as a file for Excel, for reading and printing, or for other programs.
  route("GET", "/download/:name", "report", async ({ s, req, reply, query, session }) => {
    const { name } = req.params as { name: string }, lang = session.user.lang as "en" | "ne", list = Object.hasOwn(LISTS, name) ? LISTS[name]! : null, { from, to } = list ? { from: query.from, to: query.to } : range(s, query);
    const r = list ? list.make(s, query as unknown as Record<string, string>) : runReport(s, name, from!, to!), date = (d: string) => `${formatBs(d, lang)} (${d})`, today = s.today();
    const period = (r.ranged || list) && (from || to) ? [from, to].map((d) => (d ? date(d) : "...")).join(" – ") : date(today), h = { shop: shopName(s, key) || "Arogya", title: translate(lang, list?.title ?? REPORT_TITLES[name]!), period, lang };
    const file = query.format === "csv" ? toCsvFile(r, h) : query.format === "pdf" ? await toPdf(s, r, h) : toXlsx(r, h);
    return reply.type({ csv: "text/csv; charset=utf-8", pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }[query.format]).header("content-disposition", `attachment; filename="arogya-${name === "udharo" || name === "customers" ? "credit" : name === "medicines" ? "stock" : name}-${today}.${query.format}"`).send(file);
  }, { query: filters.extend({ format: z.enum(["xlsx", "pdf", "csv"]).default("xlsx") }) });

  // --- Settings ---
  route("GET", "/settings", "settings", ({ s }) => getConfig(s));
  route("PUT", "/settings", "settings", ({ s, actor, body }) => { backup.checkFolder(body.backup.folder); saveConfig(s, actor, body); }, { body: S.configSchema });
  route("GET", "/logo", "account", ({ s, reply }) => { const l = getLogo(s); if (!l) throw new AppError("not_found", 404); return reply.type("image/png").send(Buffer.from(l.png, "base64")); });
  route("PUT", "/settings/logo", "settings", ({ s, actor, body }) => setLogo(s, actor, body.image), { body: z.object({ image: z.string().max(900_000).nullable() }) });
  route("POST", "/clock/confirm", "settings", ({ s, actor }) => confirmClock(s, actor));
  route("GET", "/users", "users", ({ s }) => auth.listUsers(s));
  route("POST", "/users", "users", ({ s, actor, body }) => auth.createUser(s, actor, body), { body: S.userInput });
  route("PUT", "/users/:id", "users", ({ s, actor, id, body }) => auth.editUser(s, actor, id, body), { body: S.userEdit });
  route("GET", "/audit", "audit", ({ s, query }) => s.all("select a.id, a.created_at, a.action, a.entity, a.entity_id, a.before_json, a.after_json, u.name user_name from audit_log a left join users u on u.id = a.user_id where (? = '' or date(a.created_at, '+5 hours', '+45 minutes') >= ?) and (? = '' or date(a.created_at, '+5 hours', '+45 minutes') <= ?) and (? = 0 or a.user_id = ?) order by a.id desc limit 50 offset ?", query.from ?? "", query.from ?? "", query.to ?? "", query.to ?? "", Number(query.show) || 0, Number(query.show) || 0, query.offset), { query: filters });

  route("GET", "/backups", "backup", ({ s }) => backup.listBackups(s));
  route("POST", "/backups", "backup", ({ s }) => backup.backupNow(s, "manual"));
  route("PUT", "/backups/password", "backup", ({ s, actor, body }) => backup.setBackupPassword(s, actor, body.password), { body: S.backupPasswordInput });
  route("GET", "/backups/:file", "backup", ({ s, req, reply }) => {
    const f = (req.params as { file: string }).file;
    return reply.type("application/octet-stream").header("content-disposition", `attachment; filename="${f.replace(/[^\w.-]/g, "")}"`).send(backup.readBackup(s, f));
  });
  route("POST", "/backups/:file/restore", "backup", ({ s, actor, req, body }) => backup.restore(s, actor, backup.readBackup(s, (req.params as { file: string }).file), body.password), { body: z.object({ password: z.string().max(200).optional() }) });
  route("POST", "/restore", "backup", ({ s, actor, req }) => backup.restore(s, actor, asBuffer(req.body), restorePassword(req.headers["x-backup-password"])), { bodyLimit: 500 * MB });

  route("GET", "/data/template.csv", "data", ({ reply }) => csv(reply, "arogya-template", transfer.template()));
  route("GET", "/data/medicines.csv", "data", ({ s, reply }) => csv(reply, "arogya-medicines", transfer.exportMedicines(s)));
  route("POST", "/data/import", "data", ({ s, actor, body }) => transfer.importCsv(s, actor, body.csv, body.dryRun), { body: z.object({ csv: z.string().min(1, "required"), dryRun: z.boolean() }), bodyLimit: 20 * MB });

  route("GET", "/licence", "licence", ({ s }) => licenceStatus(s, key));
  route("POST", "/licence", "licence", ({ s, actor, body }) => installLicence(s, actor, key, body.text), { body: z.object({ text: z.string().min(1, "required").max(5000) }) });
}
const asBuffer = (b: unknown) => { if (!Buffer.isBuffer(b)) throw new AppError("backup_damaged", 400); return b; };
const restorePassword = (h: string | string[] | undefined) => (typeof h === "string" && h ? decodeURIComponent(h) : undefined);

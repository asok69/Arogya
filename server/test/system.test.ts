import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { safeError } from "../src/app.ts";
import { shop, type Shop } from "./helpers.ts";
import { computerId } from "../src/services/licence.ts";
import { dailyBackup, makeBackup } from "../src/services/backup.ts";

describe("purchases", () => {
  it("adds stock, shares bill charges into cost, and tracks what is due", async () => {
    const t = await shop(), a = await t.medicine(), b = await t.medicine();
    const items = [{ medicineId: a, batchNo: "A1", expiry: "12/2027", packs: 10, freePacks: 1, ratePackPaisa: 8000, mrpPackPaisa: 10000 }, { medicineId: b, batchNo: "B1", expiry: "12/2027", packs: 5, ratePackPaisa: 4000, mrpPackPaisa: 5000 }];
    const body = { idempotencyKey: t.key(), supplierId: t.supplier, supplierBillNo: "X-1", billDate: "2026-12-20", items, discountPaisa: 5000, otherChargesPaisa: 1000, expectedTotalPaisa: 96000, paidPaisa: 40000 };
    const r = await t.staff.post("/purchases", body); expect(r.status).toBe(200);
    expect(t.store.all("select qty_on_hand q, cost_total_paisa c from batches order by id")).toEqual([{ q: 110, c: 76800 }, { q: 50, c: 19200 }]);
    expect((await t.owner.get("/suppliers/" + t.supplier)).body.supplier.duePaisa).toBe(56000);
    expect((await t.staff.post("/purchases", { ...body, idempotencyKey: t.key() })).body.code).toBe("duplicate_bill");
    expect((await t.staff.post("/purchases", { ...body, idempotencyKey: t.key(), supplierBillNo: "X-2", items: [{ ...items[0], expiry: "11/2026" }] })).body.fields).toEqual({ "items.0.expiry": "batch_expired_field" });
    await t.owner.post(`/purchases/${r.body.id}/void`, { reason: "Wrong" }); expect((await t.owner.get("/suppliers/" + t.supplier)).body.supplier.duePaisa).toBe(0);
    expect(t.store.num("select sum(qty_on_hand) from batches")).toBe(0); t.consistent();
  });
  it("cannot void a purchase after a sale, and supplier returns reduce the due", async () => {
    const t = await shop(), m = await t.medicine(), b = await t.receive(m); await t.sale(t.staff, [{ medicineId: m, units: 1 }]);
    expect((await t.owner.post("/purchases/1/void", { reason: "x" })).body.code).toBe("purchase_used");
    const back = (units: number) => t.owner.post("/supplier-returns", { idempotencyKey: t.key(), supplierId: t.supplier, reason: "Expiring", items: [{ batchId: b, units, creditPaisa: 7000 }] });
    expect((await back(100)).body.code).toBe("not_enough_stock"); expect((await back(10)).status).toBe(200);
    expect((await t.owner.get("/suppliers/" + t.supplier)).body.supplier.duePaisa).toBe(73000); expect(t.qty(b)).toBe(89);
    await t.owner.post("/stock/adjust", { batchId: b, type: "disposal", units: 89, reason: "Damaged" }); expect(t.qty(b)).toBe(0);
    expect((await t.owner.post("/stock/adjust", { batchId: b, type: "adjustment", units: -1, reason: "x" })).body.code).toBe("not_enough_stock"); t.consistent();
  });
});

describe("permissions", () => {
  it("states who may use every address", async () => {
    const t = await shop(); expect(t.app.access.size).toBeGreaterThan(60);
    expect([...t.app.access].filter(([, a]) => a === "public").map(([r]) => r).sort()).toEqual(["GET /me", "POST /login", "POST /recover", "POST /setup", "POST /setup/restore"]);
    for (const [r, a] of t.app.access) {
      const [method, url] = r.split(" ") as ["GET" | "POST" | "PUT", string], path = url.replace(":id", "1").replace(":name", "sales").replace(":file", "x");
      const call = (c: typeof t.staff) => (method === "GET" ? c.get(path) : method === "PUT" ? c.put(path) : c.post(path));
      if (a !== "public") expect((await call(t.client())).status, r).toBe(401);
    }
  });
  it("keeps owner-only addresses and cost prices from staff", async () => {
    const t = await shop(), m = await t.medicine(); await t.receive(m); const s = await t.sale(t.staff, [{ medicineId: m, units: 1 }]);
    const { can } = await import("@shared/permissions.ts"); let checked = 0;
    for (const [r, a] of t.app.access) {
      if (a === "public" || a === "locked" || can("staff", a)) continue;
      const [method, url] = r.split(" ") as ["GET", string], path = url.replace(":id", "1").replace(":name", "profit").replace(":file", "x"); checked++;
      expect((method === "GET" ? await t.staff.get(path) : (method as string) === "PUT" ? await t.staff.put(path) : await t.staff.post(path)).status, r).toBe(403);
    }
    expect(checked).toBeGreaterThan(20);
    for (const u of ["/medicines/" + m, "/medicines", "/purchases", "/purchases/1", "/sales/" + s.body.id, "/sales", "/stock/expiry", "/suppliers", "/dashboard"])
      expect(JSON.stringify((await t.staff.get(u)).body), u).not.toMatch(/cost|rate|due|lineTotal|salesToday|udharoPaisa|"totalPaisa":80000/i);
    expect(JSON.stringify((await t.staff.post("/quote", { items: [{ medicineId: m, units: 1 }] })).body)).not.toMatch(/cost/i);
    const d = (await t.staff.get("/medicines/" + m)).body.medicine; expect((await t.staff.put("/medicines/" + m, { ...d, prescriptionRequired: false, isActive: true, unitsPerPack: 5 })).body.code).toBe("owner_only");
  });
});

describe("login", () => {
  it("limits wrong tries, locks when idle, and ends sessions", async () => {
    const t = await shop();
    t.clock.now = new Date(t.clock.now.getTime() + 11 * 60_000);
    expect((await t.staff.get("/medicines")).body.code).toBe("locked"); expect((await t.staff.post("/unlock", { password: "nope" })).body.code).toBe("wrong_login");
    expect((await t.staff.post("/unlock", { password: "staff-pass-1" })).status).toBe(200); expect((await t.staff.get("/medicines")).status).toBe(200);
    for (let i = 0; i < 5; i++) await t.client().post("/login", { username: "staff", password: "wrong" });
    expect((await t.client().post("/login", { username: "staff", password: "staff-pass-1" })).status).toBe(429);
    const staffId = t.store.num("select id from users where username = 'staff'");
    await t.owner.post("/unlock", { password: "owner-pass-1" });
    await t.owner.put("/users/" + staffId, { name: "Staff", role: "staff", isActive: false }); expect((await t.staff.get("/medicines")).status).toBe(401);
    expect((await t.owner.put("/users/1", { name: "Owner", role: "staff", isActive: true })).body.code).toBe("last_owner");
  });
  it("recovers the owner with a code that works once", async () => {
    const t = await shop(), c = t.client(); expect(t.recoveryCode).toMatch(/^(\w{5}-){3}\w{5}$/);
    const r = await c.post("/recover", { username: "owner", code: t.recoveryCode.toLowerCase(), password: "new-owner-pass" }); expect(r.status).toBe(200);
    await t.login("owner", "new-owner-pass"); expect((await t.owner.get("/users")).status).toBe(401);
    expect((await c.post("/recover", { username: "owner", code: t.recoveryCode, password: "another-pass" })).body.code).toBe("wrong_code");
    expect((await c.post("/setup", { name: "x", username: "thief", password: "thief-pass" })).status).toBe(403);
  });
  it("refuses other websites", async () => {
    const t = await shop(), go = (headers: Record<string, string>) => t.app.inject({ method: "POST", url: "/api/lock", headers: { host: "localhost:4780", cookie: t.staff.cookie, "x-csrf": t.staff.csrf, ...headers }, payload: {} }).then((r) => r.statusCode);
    expect(await go({ origin: "http://evil.test" })).toBe(403); expect(await go({ host: "evil.test" })).toBe(403); expect(await go({ "x-csrf": "guess" })).toBe(403); expect(await go({ origin: "http://localhost:4780" })).toBe(200);
  });
});

describe("backup", () => {
  const totals = (t: Shop) => ({ value: t.store.num("select sum(qty_on_hand * mrp_pack_paisa) from batches"), sales: t.store.num("select sum(total_paisa) from sales"), rows: t.store.num("select count(*) from stock_movements") });
  it("restores into an empty installation with matching totals, with a password", async () => {
    const t = await shop(), m = await t.medicine(), c = await t.customer(); await t.receive(m); await t.sale(t.staff, [{ medicineId: m, units: 7 }], { customerId: c, credit: true });
    await t.owner.put("/backups/password", { password: "backup-secret" }); const data = makeBackup(t.store); expect(data.includes("SQLite format")).toBe(false);
    const n = await shop({ owner: false }), x = n.client();
    expect((await x.raw("/setup/restore", data)).body.code).toBe("backup_password_needed"); expect((await x.raw("/setup/restore", data, "wrong-pass")).body.code).toBe("backup_password_wrong");
    const broken = Buffer.from(data); broken[broken.length - 9]! ^= 1; expect((await x.raw("/setup/restore", broken, "backup-secret")).body.code).toBe("backup_damaged");
    expect((await x.raw("/setup/restore", data, "backup-secret")).status).toBe(200);
    expect(totals(n)).toEqual(totals(t)); const o = await n.login("owner", "owner-pass-1");
    expect((await o.get("/customers/" + c)).body.customer.balancePaisa).toBe(7000); expect((await t.sale.call(null, o, [])).status).toBe(400);
    expect(n.store.sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
  });
  it("undoes changes after a restore and keeps a safety copy", async () => {
    const t = await shop(), m = await t.medicine(), b = await t.receive(m); const f = (await t.owner.post("/backups")).body.file; await t.sale(t.staff, [{ medicineId: m, units: 7 }]); expect(t.qty(b)).toBe(93);
    expect((await t.owner.post(`/backups/${f}/restore`)).status).toBe(200); expect(t.qty(b)).toBe(100); expect((await t.owner.get("/users")).status).toBe(401);
    expect(readdirSync(join(t.dir, "backups")).some((x) => x.includes("before-restore"))).toBe(true);
    expect(readdirSync(t.dir).filter((x) => /tmp|restore-|\.old/.test(x))).toEqual([]);
  });
  it("makes one daily copy, keeps the last 30, and reports a missing drive", async () => {
    const t = await shop(), usb = join(t.dir, "usb"); mkdirSync(usb); const cfg = (await t.owner.get("/settings")).body;
    expect((await t.owner.put("/settings", { ...cfg, backup: { folder: join(t.dir, "nope") } })).body.code).toBe("folder_unusable");
    await t.owner.put("/settings", { ...cfg, backup: { folder: usb } });
    expect(dailyBackup(t.store)).toBe(true); expect(dailyBackup(t.store)).toBe(false);
    for (let i = 1; i <= 32; i++) { t.clock.now = new Date(t.clock.now.getTime() + 24 * 3600_000); dailyBackup(t.store); }
    expect(readdirSync(usb).length).toBe(30);
    (await import("node:fs")).rmSync(usb, { recursive: true }); t.clock.now = new Date(t.clock.now.getTime() + 24 * 3600_000);
    expect(() => dailyBackup(t.store)).toThrow("backup_folder_failed"); const o = await t.login("owner", "owner-pass-1"); expect((await o.get("/dashboard")).body.backupError).toBeTruthy();
  });
});

describe("CSV import", () => {
  const head = "brand_name,generic_name,strength,form,units_per_pack,prescription_required,batch_no,expiry,quantity_units,cost_per_pack,mrp_per_pack,supplier\r\n";
  it("lists problems by row and saves nothing until all rows are right", async () => {
    const t = await shop(), go = (csv: string, dryRun = false) => t.owner.post("/data/import", { csv: head + csv, dryRun });
    const r = await go("Cetamol,Paracetamol,500 mg,tablet,10,no,A1,12/2027,95,8,10,Dist\r\n,x,,,0,maybe,A2,13/2027,1.5,a,0,\r\n");
    expect(r.body.problems.map((p: any) => `${p.row} ${p.column}`)).toEqual(["3 prescription_required", "3 units_per_pack", "3 brand_name"]); expect(t.store.num("select count(*) from medicines")).toBe(0);
    const good = "Cetamol,Paracetamol,500 mg,tablet,10,no,A1,12/2027,95,8,10,Dist\r\nCetamol,Paracetamol,500 mg,tablet,10,no,A2,06/2028,20,8,10,Dist\r\n";
    expect((await go(good, true)).body).toMatchObject({ problems: [], medicines: 1, batches: 2 }); expect(t.store.num("select count(*) from medicines")).toBe(0);
    await go(good); expect(t.store.all("select qty_on_hand q, cost_total_paisa c from batches")).toEqual([{ q: 95, c: 7600 }, { q: 20, c: 1600 }]);
    expect((await go(good)).body.problems).toHaveLength(2); t.consistent();
    const out = (await t.owner.get("/data/medicines.csv")).body as string; expect(out).toContain("Cetamol"); expect(out).not.toMatch(/A1|shelf|cost|mrp/);
  });
});

describe("reports", () => {
  it("matches bills, returns and costs", async () => {
    const t = await shop(), m = await t.medicine(); await t.receive(m); const s = await t.sale(t.staff, [{ medicineId: m, units: 20 }]), item = t.store.num("select id from sale_items");
    await t.staff.post(`/sales/${s.body.id}/returns`, { idempotencyKey: t.key(), reason: "x", refundMethod: "cash", items: [{ saleItemId: item, units: 5, condition: "sellable" }, { saleItemId: item, units: 5, condition: "damaged" }] });
    const get = async (n: string) => (await t.owner.get("/reports/" + n)).body;
    expect((await get("profit")).totals).toEqual({ units: 10, sales: 10000, cost: 12000, profit: -2000 }); expect((await get("sales")).totals).toMatchObject({ total: 20000, returned: 10000, net: 10000, cash: 20000 });
    expect((await get("stock-value")).totals).toMatchObject({ units: 85, cost: 68000, mrp: 85000 }); expect((await get("losses")).rows[0]).toMatchObject({ units: -5, cost: -4000 }); expect((await get("dues")).totals.due).toBe(80000);
    for (const n of ["expiry", "udharo", "closings"]) expect((await t.owner.get("/reports/" + n)).status).toBe(200);
    expect((await t.owner.get("/download/sales?format=csv")).body).toContain("Net sales (Rs)"); expect((await t.owner.get("/reports/constructor")).status).toBe(404);
  });
});

describe("licence", () => {
  const keys = generateKeyPairSync("ed25519"), pub = keys.publicKey.export({ type: "spki", format: "pem" }) as string;
  const make = (over: object = {}, key = keys.privateKey) => { const data = JSON.stringify({ licenceId: "L1", shopName: "Licensed Pharmacy", computerId: computerId(), issuedOn: "2026-12-01", expiresOn: "2027-01-31", ...over }); return JSON.stringify({ data, signature: sign(null, Buffer.from(data), key).toString("base64") }); };
  it("blocks only new sales and purchases without a valid licence", async () => {
    const t = await shop({ licenceKey: pub }), m = await t.medicine();
    expect((await t.sale(t.staff, [{ medicineId: m, units: 1 }], { expectedTotalPaisa: 0 })).body.code).toBe("licence_missing");
    for (const [text, code] of [["{}", "licence_invalid"], [make({}, generateKeyPairSync("ed25519").privateKey), "licence_invalid"], [make({ computerId: "AAAA" }), "licence_wrong_computer"], [make({ expiresOn: "2026-12-26" }), "licence_expired"], [make().replace("Licensed", "Stolen"), "licence_invalid"]] as const) expect((await t.owner.post("/licence", { text })).body.code).toBe(code);
    expect((await t.owner.post("/licence", { text: make() })).status).toBe(200); expect((await t.staff.get("/me")).body.config.shop.name).toBe("Licensed Pharmacy");
    await t.receive(m); const c = await t.customer(); expect((await t.sale(t.staff, [{ medicineId: m, units: 1 }], { customerId: c, credit: true })).status).toBe(200);
    t.clock.now = new Date("2027-02-01T06:00:00Z"); const o = await t.login("owner", "owner-pass-1"); expect((await t.sale(o, [{ medicineId: m, units: 1 }])).body.code).toBe("licence_expired");
    expect((await o.post(`/customers/${c}/payments`, { idempotencyKey: t.key(), amountPaisa: 500, method: "cash" })).status).toBe(200); expect((await o.get("/download/sales?format=pdf")).status).toBe(200); expect((await o.post("/backups")).status).toBe(200);
  });
});

describe("speed", () => {
  it("searches 10,000 medicines within 100 ms", async () => {
    const t = await shop(), ins = t.store.sqlite.prepare("insert into medicines (brand_name, generic_name, strength, form, manufacturer, category, shelf_location, units_per_pack, reorder_level_units, search_text, created_at) values (?, ?, ?, 'tablet', 'M', '', '', 10, 0, ?, '')");
    const bat = t.store.sqlite.prepare("insert into batches (medicine_id, batch_no, expiry_date, units_per_pack, mrp_pack_paisa, sell_pack_paisa, units_received, cost_total_paisa, created_at) values (?, 'B', '2028-01-31', 10, 100, 100, 10, 10, '')");
    t.store.tx(() => { for (let i = 0; i < 10_000; i++) { const b = "Brand" + ((i * 7919) % 10007), g = "Generic" + (i % 400); const r = ins.run(b, g, i % 9 + "00 mg", `${b} ${g} ${i % 9}00 mg tablet`.toLowerCase()); bat.run(r.lastInsertRowid); bat.run(r.lastInsertRowid); } });
    const times: number[] = [];
    for (const q of ["b", "brand99", "generic12 500", "tablet", "zzz", "9"]) { const a = performance.now(); expect((await t.staff.get("/medicines?q=" + encodeURIComponent(q))).status).toBe(200); times.push(performance.now() - a); }
    console.log("search ms", times.map((x) => x.toFixed(1)).join(" ")); expect(Math.max(...times)).toBeLessThan(100);
  });
});

describe("updates", () => {
  it("copies the database before an update and refuses an older version", async () => {
    const t = await shop(), { Store } = await import("../src/store.ts"), m = await t.medicine(); await t.receive(m); t.store.close();
    const next = new Store(t.dir, "server/migrations", () => t.clock.now, "2.0.0"); expect(next.num("select sum(qty_on_hand) from batches")).toBe(100);
    expect(readdirSync(join(t.dir, "backups")).filter((f) => f.startsWith("before-update-"))).toHaveLength(1);
    next.sqlite.exec("insert into __drizzle_migrations (hash, created_at) values ('x', 9999999999999)"); next.close();
    expect(() => new Store(t.dir, "server/migrations")).toThrow("newer version");
  });
});

describe("error log", () => {
  it("does not contain customer details", () => {
    const e = new Error("Failed query: insert into customers\nparams: Secret Name,9811111111", { cause: new Error("NOT NULL constraint failed") });
    const text = JSON.stringify(safeError(e)); expect(text).not.toMatch(/Secret|98111/); expect(text).toContain("NOT NULL");
    expect(JSON.stringify(safeError(new Error("Failed query params: Secret Name")))).not.toContain("Secret");
  });
});

describe("shop logo", () => {
  it("accepts only a small PNG from the owner, and keeps it in backups", async () => {
    const t = await shop(), png = "data:image/png;base64," + (await import("node:fs")).readFileSync("client/public/app-icon-192.png").toString("base64");
    expect((await t.staff.get("/logo")).status).toBe(404); expect((await t.staff.put("/settings/logo", { image: png })).status).toBe(403);
    for (const image of ["data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,PHN2Zz48L3N2Zz48c3ZnPjwvc3ZnPjxzdmc+PC9zdmc+PHN2Zz4=", "x"]) expect((await t.owner.put("/settings/logo", { image })).body.code).toBe("image_unusable");
    expect((await t.owner.put("/settings/logo", { image: png })).status).toBe(200); expect((await t.staff.get("/logo")).status).toBe(200); expect((await t.staff.get("/me")).body.logo).toMatch(/^[0-9a-f]{12}$/);
    const n = await shop({ owner: false }); await n.client().raw("/setup/restore", makeBackup(t.store)); expect((await (await n.login("staff", "staff-pass-1")).get("/logo")).status).toBe(200);
    await t.owner.put("/settings/logo", { image: null }); expect((await t.staff.get("/me")).body.logo).toBeNull();
  });
});

describe("lists, filters and downloads", () => {
  it("adds up only what customers owe, and filters bills", async () => {
    const t = await shop(), m = await t.medicine(), a = await t.customer(), b = await t.customer(); await t.receive(m);
    const one = [{ medicineId: m, units: 10, batchId: null }];
    await t.sale(t.staff, one, { customerId: a, payments: [{ method: "cash", amountPaisa: 4000 }] }); await t.sale(t.staff, one, { customerId: b, payments: [] }); await t.sale(t.staff, one);
    // Customer b is owed money by the shop. That must not hide what a owes.
    const pay = await t.owner.post(`/customers/${b}/payments`, { idempotencyKey: t.key(), amountPaisa: 10000, method: "cash" }); expect(pay.status).toBe(200);
    const bill = (await t.owner.get("/sales?pay=credit&sort=old")).body; expect(bill.count).toBe(2); expect((await t.owner.post(`/sales/${bill.rows[1].id}/void`, { reason: "x" })).status).toBe(200);
    expect((await t.owner.get("/customers/" + b)).body.customer.balancePaisa).toBe(-10000);
    expect((await t.staff.get("/customers/summary")).body).toMatchObject({ totalPaisa: 6000, customers: 1, receivedPaisa: 10000 }); expect((await t.owner.get("/dashboard")).body.udharoPaisa).toBe(6000); expect((await t.owner.get("/reports/udharo")).body.totals.balance).toBe(6000);
    expect((await t.staff.get("/customers?show=owes")).body.map((c: { id: number }) => c.id)).toEqual([a]);
    const get = async (q: string) => (await t.owner.get("/sales?" + q)).body; expect(await get("")).toMatchObject({ count: 3, totalPaisa: 20000 }); expect((await get("status=voided")).count).toBe(1); expect((await get("pay=cash")).count).toBe(2); expect((await get("to=2020-01-01")).count).toBe(0); expect((await get("sort=old")).rows[0].billSeq).toBe(1);
    expect((await t.staff.get("/sales")).body.totalPaisa).toBeUndefined();
  });
  it("filters and sorts stock and purchases, and keeps costs from staff", async () => {
    const t = await shop(), a = await t.medicine({ category: "Pain", reorderLevelUnits: 500 }), b = await t.medicine({ category: "Heart" }); await t.receive(a); await t.receive(b, { packs: 2, mrpPackPaisa: 50000, ratePackPaisa: 40000 }); await t.medicine();
    const ids = async (q: string) => (await t.staff.get("/medicines?list=1&" + q)).body.rows.map((m: { id: number }) => m.id);
    expect(await ids("show=low")).toEqual([a]); expect((await ids("show=in&sort=less"))).toEqual([b, a]); expect(await ids("category=Heart")).toEqual([b]); expect((await ids("show=out")).length).toBe(1); expect((await ids("sort=dear"))[0]).toBe(b);
    expect((await t.owner.get("/purchases?sort=high")).body.rows[0].totalPaisa).toBe(80000); expect((await t.staff.get("/purchases?sort=high")).body.rows[0].totalPaisa).toBeUndefined(); expect((await t.owner.get("/purchases?supplier=999")).body.count).toBe(0);
  });
  it("makes every list and report as Excel, PDF and CSV, for the owner only", async () => {
    const t = await shop(), m = await t.medicine({ brandName: "<Tom & \"Co\">" }), c = await t.customer(); await t.receive(m); await t.sale(t.owner, [{ medicineId: m, units: 3, batchId: null }], { customerId: c, credit: true });
    await t.owner.post("/customers", { name: "राम श्रेष्ठ Shop", phone: "" }); await t.owner.put("/account/language", { lang: "ne" });
    for (const name of ["sales", "profit", "stock-value", "expiry", "losses", "dues", "udharo", "closings", "bills", "medicines", "customers", "purchases", "suppliers", "reorder"]) {
      expect((await t.staff.get(`/download/${name}`)).status).toBe(403);
      for (const [format, start] of [["xlsx", "PK"], ["pdf", "%PDF-"], ["csv", "\ufeff"]]) { const r = await t.owner.get(`/download/${name}?format=${format}&from=2026-12-01&to=2026-12-27`); expect([name, format, r.status, String(r.body).startsWith(start!)]).toEqual([name, format, 200, true]); }
    }
    expect((await t.owner.get("/download/constructor")).status).toBe(404);
  });
  it("shows today's highlights, compared with yesterday at the same time, without amounts for staff", async () => {
    const t = await shop(), m = await t.medicine(), c = await t.customer(); await t.receive(m); const sell = async (units: number, o = {}) => t.sale(await t.login("staff", "staff-pass-1"), [{ medicineId: m, units, batchId: null }], o);
    await sell(10); t.clock.now = new Date("2026-12-27T10:00:00Z"); await sell(20); // yesterday: 100 in the morning, 200 later
    t.clock.now = new Date("2026-12-28T06:30:00Z"); await sell(5, { customerId: c, credit: true });
    const o = await t.login("owner", "owner-pass-1"), st = await t.login("staff", "staff-pass-1"), d = (await o.get("/dashboard")).body;
    expect(d).toMatchObject({ billsToday: 1, salesTodayPaisa: 5000, yesterdayPaisa: 30000, yesterdayByNowPaisa: 10000, topMedicinePaisa: 5000, creditTodayPaisa: 5000, medicinesToday: 1 }); expect(d.week.at(-1).paisa).toBe(5000); expect(d.week.at(-2).paisa).toBe(30000);
    const seen = (await st.get("/dashboard")).body; expect(seen.topMedicine).toBe(d.topMedicine); expect(Object.keys(seen).filter((k) => /Paisa|week/.test(k))).toEqual([]);
  });
  it("enforces the discount limit exactly, and follows a changed setting", async () => {
    const t = await shop(), m = await t.medicine(); await t.receive(m); const items = [{ medicineId: m, units: 10, batchId: null }], give = (who: typeof t.owner, discountPaisa: number) => t.sale(who, items, { discountPaisa });
    expect((await give(t.staff, 500)).status).toBe(200); expect((await give(t.staff, 501)).body.code).toBe("discount_limit"); expect((await give(t.owner, 5000)).status).toBe(200); expect((await give(t.owner, 10001)).body.code).toBe("discount_too_big");
    const cfg = (await t.owner.get("/settings")).body; await t.owner.put("/settings", { ...cfg, limits: { ...cfg.limits, staffDiscountPercent: 10 } }); expect((await give(t.staff, 1000)).status).toBe(200); expect((await give(t.staff, 1001)).body.code).toBe("discount_limit");
  });
});

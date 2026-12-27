/** Fills an EMPTY development database with a made-up shop and two months of business. Never packaged with the app. */
import { randomBytes } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { addDays, kathmanduDate } from "@shared/dates.ts";
import { purchaseInput, quoteInput, saleInput, type PayMethod } from "@shared/schemas.ts";
import { createUser, setupOwner } from "../server/src/services/auth.ts";
import { getConfig, saveConfig } from "../server/src/services/common.ts";
import { closeDay, createCustomer, customerBalance, drawer, recordCash, setCustomerOpening, takePayment } from "../server/src/services/customers.ts";
import { createSupplier, paySupplier, savePurchase, supplierAccount } from "../server/src/services/purchases.ts";
import { quote, saveReturn, saveSale, voidSale } from "../server/src/services/sales.ts";
import { createMedicine, stockMismatches } from "../server/src/services/stock.ts";
import { Store, type Actor } from "../server/src/store.ts";
import { DEMO_MAKERS, DEMO_MEDICINES } from "./demo-medicines.ts";

const dir = resolve(process.env.AROGYA_DATA_DIR || join(homedir(), "ArogyaDev"));
if (existsSync(join(dir, "arogya.sqlite"))) { console.error(`Stopped: ${dir} already has a database. Made-up data only goes into an empty folder.`); process.exit(1); }

// The same "random" choices every time, so the demo shop always looks alike.
let state = 20831227;
const rnd = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1)), pick = <T,>(x: readonly T[]): T => x[int(0, x.length - 1)]!;
const key = () => randomBytes(12).toString("hex"), pass = () => randomBytes(6).toString("base64url"), DAYS = 60, real = Date.now(), realToday = kathmanduDate(new Date(real));
/** A time of day in Kathmandu, `ago` days back. Never in the future. */
const at = (ago: number, hour: number, minute = 0) => new Date(Math.min(real - 1000, Date.parse(`${addDays(realToday, -ago)}T00:00:00+05:45`) + (hour * 60 + minute) * 60_000));
let now = at(DAYS + 1, 9);
// A half-made shop must not be left behind.
process.on("uncaughtExceptionMonitor", () => { s.close(); for (const x of ["", "-wal", "-shm"]) rmSync(join(dir, "arogya.sqlite" + x), { force: true }); });
const s = new Store(dir, resolve("server/migrations"), () => now);
const ownerPass = pass(), staffPass = pass();
await setupOwner(s, { name: "Demo Owner", username: "owner", password: ownerPass });
const owner: Actor = { id: 1, role: "owner", name: "Demo Owner" };
const staff: Actor = { id: (await createUser(s, owner, { name: "Demo Staff", username: "staff", password: staffPass, role: "staff" })).id, role: "staff", name: "Demo Staff" };

s.tx(() => {
  const cfg = getConfig(s);
  saveConfig(s, owner, { ...cfg, shop: { ...cfg.shop, name: "Sagarmatha Demo Pharmacy", address: "Demo Marg, Kathmandu (not a real shop)", phone: "01-0000000", registrationNo: "DEMO-0001", registrationExpiry: addDays(realToday, 40) }, receipt: { ...cfg.receipt, footer: "Demo receipt. Thank you." } });
  const suppliers = ["Annapurna Demo Distributors", "Bagmati Demo Pharma", "Koshi Demo Medico", "Lumbini Demo Traders"].map((name, i) => createSupplier(s, owner, { name, phone: `01-000000${i + 1}`, address: "Kathmandu", pan: "", isActive: true }).id);
  const shelf = new Map([...new Set(DEMO_MEDICINES.map((m) => m.category))].map((c, i) => [c, "ABCDEFGHIJKLMN"[i]!]));
  const stock = DEMO_MEDICINES.flatMap((m) => DEMO_MAKERS.slice(0, m.makers).map((maker, n) => {
    const mrp = Math.round(m.mrp * (1 + n * 0.08)) * 100, busy = n === 0 ? pick([1, 2, 3]) : 1;
    const id = createMedicine(s, owner, { brandName: `${maker} ${m.generic}`, genericName: m.generic, strength: m.strength, form: m.form, manufacturer: `${maker} Demo Labs`, category: m.category, shelfLocation: shelf.get(m.category)! + int(1, 6), barcode: null, unitsPerPack: m.pack, reorderLevelUnits: m.pack * 2, prescriptionRequired: m.rx, isActive: true }).id;
    return { ...m, id, mrp, busy, supplier: pick(suppliers) };
  }));

  let bill = 100;
  const receive = (list: typeof stock, expiry: () => string, packs: (m: (typeof stock)[number]) => number) => {
    for (const supplierId of suppliers) {
      const mine = list.filter((m) => m.supplier === supplierId);
      for (let i = 0; i < mine.length; i += 25) {
        const items = mine.slice(i, i + 25).map((m) => { const n = packs(m); return { medicineId: m.id, batchNo: `DM${int(1000, 9999)}`, expiry: expiry(), packs: n, freePacks: n >= 10 && rnd() < 0.4 ? Math.floor(n / 10) : 0, ratePackPaisa: Math.round((m.mrp * int(72, 84)) / 10000) * 100, mrpPackPaisa: m.mrp }; });
        const total = items.reduce((a, x) => a + x.packs * x.ratePackPaisa, 0);
        savePurchase(s, owner, purchaseInput.parse({ idempotencyKey: key(), supplierId, supplierBillNo: `DEMO-${++bill}`, billDate: s.today(), items, expectedTotalPaisa: total, paidPaisa: Math.round((total * pick([0, 50, 100])) / 10000) * 100, payMethod: "bank" }));
      }
    }
  };
  const month = (n: number) => { const d = new Date(`${realToday}T00:00:00Z`); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).toISOString().slice(0, 7); };
  receive(stock, () => month(int(8, 30)), (m) => int(9, 16) * m.busy + (m.mrp < 10000 ? 8 : 0));
  let soon = 0;
  // Older stock that is now expired, or will be soon.
  now = at(DAYS + 1, 10); receive(stock.filter((_, i) => i % 12 === 3), () => month(-1), () => int(8, 12));
  receive(stock.filter((_, i) => i % 9 === 5), () => month(soon++ % 3), () => int(12, 18));

  const people = ["Aarav Demo", "Bina Demo", "Chandra Demo", "Deepa Demo", "Gopal Demo", "Isha Demo", "Kiran Demo", "Laxmi Demo", "Manoj Demo", "Nisha Demo", "Prakash Demo", "Sunita Demo"].map((name, i) => createCustomer(s, owner, { name, phone: `98000000${String(i + 10)}`, address: pick(["Baneshwor", "Kalanki", "Patan", "Chabahil"]), isActive: true }).id);
  for (const id of people.slice(0, 4)) setCustomerOpening(s, owner, id, int(2, 15) * 10000);
  recordCash(s, owner, { idempotencyKey: key(), direction: "in", amountPaisa: 300000, reason: "Change for the drawer" });

  const doctors = ["Dr. A. Demo", "Dr. B. Demo", "Dr. C. Demo"], weighted = stock.flatMap((m) => Array<typeof m>(m.busy * (m.mrp < 12000 ? 3 : 1)).fill(m));
  for (let ago = DAYS; ago >= 0; ago--) {
    const bills = int(9, 17), open = ago === 0 ? Math.max(0, Math.min(12, (real - at(0, 8).getTime()) / 3_600_000)) : 12;
    for (let n = 0; n < bills; n++) {
      now = new Date(at(ago, 8).getTime() + ((n + rnd()) / bills) * open * 3_600_000); if (now.getTime() > real) now = new Date(real - 1000);
      const items = [...new Set(Array.from({ length: pick([1, 1, 2, 2, 3, 4]) }, () => pick(weighted)))].map((m) => ({ medicineId: m.id, units: m.pack === 1 ? int(1, 2) : rnd() < 0.55 ? m.pack * int(1, 2) : int(1, Math.min(10, m.pack)), prescription: m.rx ? { seen: true as const, prescriber: pick(doctors), date: s.today() } : null }));
      const who = rnd() < 0.7 ? staff : owner, first = quote(s, who, quoteInput.parse({ items })), good = items.filter((_, i) => !first.lines[i]!.problem);
      if (!good.length) continue;
      const gross = quote(s, who, quoteInput.parse({ items: good })).grossPaisa, discountPaisa = gross > 50000 && rnd() < 0.2 ? Math.floor((gross * 0.04) / 100) * 100 : 0, total = gross - discountPaisa, credit = rnd() < 0.08;
      const method: PayMethod = pick(["cash", "cash", "cash", "esewa", "khalti"]), part = credit && rnd() < 0.4 ? Math.floor(total / 200) * 100 : 0;
      const sale = saveSale(s, who, saleInput.parse({ items: good, discountPaisa, idempotencyKey: key(), customerId: credit ? pick(people) : null, expectedTotalPaisa: total, payments: credit ? (part ? [{ method: "cash", amountPaisa: part }] : []) : [{ method, amountPaisa: total }] }));
      if (rnd() < 0.015) voidSale(s, owner, sale.id, "Entered by mistake");
      else if (rnd() < 0.025) { const line = s.get<{ id: number }>("select id from sale_items where sale_id = ? order by id limit 1", sale.id)!; saveReturn(s, who, sale.id, { idempotencyKey: key(), reason: pick(["Doctor changed the medicine", "Bought too many"]), refundMethod: "cash", items: [{ saleItemId: line.id, units: 1, condition: rnd() < 0.7 ? "sellable" : "damaged" }] }); }
    }
    if (rnd() < 0.5) { const c = pick(people), due = customerBalance(s, c); if (due > 5000) takePayment(s, staff, c, { idempotencyKey: key(), amountPaisa: rnd() < 0.4 ? due : Math.floor(due / 2 / 100) * 100, method: pick(["cash", "esewa"]), note: "" }); }
    if (ago === 0) break;
    now = at(ago, 20, 15);
    if (ago % 7 === 0) recordCash(s, owner, { idempotencyKey: key(), direction: "out", amountPaisa: int(2, 6) * 10000, reason: pick(["Tea and snacks", "Electricity bill", "Cleaning"]) });
    const d = drawer(s), short = rnd() < 0.12 ? pick([-1000, -500, 1000]) : 0;
    closeDay(s, staff, { expectedCashPaisa: d.expectedCashPaisa, countedCashPaisa: d.expectedCashPaisa + short, note: short ? "Small difference in change" : "" });
    now = at(ago, 20, 30);
    if (d.expectedCashPaisa > 1500000) recordCash(s, owner, { idempotencyKey: key(), direction: "out", amountPaisa: d.expectedCashPaisa - 300000, reason: "Taken to the bank" });
    if (ago % 15 === 0) for (const id of suppliers) { const due = (supplierAccount(s, id).supplier as { duePaisa: number }).duePaisa; if (due > 100000) paySupplier(s, owner, id, { idempotencyKey: key(), amountPaisa: Math.floor(due * 0.3 / 10000) * 10000, method: "bank", fromDrawer: false, note: "" }); }
    if (ago === 25) { now = at(ago, 20, 45); const low = new Set(s.all<{ id: number }>("select m.id from medicines m where coalesce((select sum(qty_on_hand) from batches where medicine_id = m.id and expiry_date >= ?), 0) <= m.reorder_level_units", s.today()).map((x) => x.id)); receive(stock.filter((m, i) => low.has(m.id) && i % 4 !== 0), () => month(int(10, 28)), (m) => int(6, 12) * m.busy); }
  }
  if (stockMismatches(s).length) throw new Error("Demo stock does not add up");
});
const count = (t: string) => s.num(`select count(*) from ${t}`), summary = `${count("medicines")} medicines, ${count("sales")} bills, ${count("customers")} customers`;
s.close();
const logins = `Owner: owner / ${ownerPass}\nStaff: staff / ${staffPass}`;
writeFileSync(join(dir, "demo-logins.txt"), logins + "\n");
console.log(`Made-up shop saved in ${dir}\n${summary}\n${logins}`);

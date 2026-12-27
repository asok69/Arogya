import { describe, expect, it } from "vitest";
import { shop } from "./helpers.ts";

describe("choosing batches", () => {
  it("sells the earliest expiry first and splits across batches", async () => {
    const t = await shop(), m = await t.medicine();
    const late = await t.receive(m, { expiry: "12/2028", packs: 1 }), early = await t.receive(m, { expiry: "03/2027", packs: 1, mrpPackPaisa: 9000 });
    const r = await t.sale(t.staff, [{ medicineId: m, units: 15 }]);
    expect(r.status).toBe(200); expect([t.qty(early), t.qty(late)]).toEqual([0, 5]);
    const d = (await t.staff.get("/sales/" + r.body.id)).body;
    expect(d.items.map((i: any) => [i.qtyUnits, i.netPaisa])).toEqual([[10, 9000], [5, 5000]]);
    expect(d.sale).toMatchObject({ fiscalYear: "2083/84", billSeq: 1, totalPaisa: 14000 }); t.consistent();
  });
  it("lets staff choose another valid batch, and shares stock between two lines", async () => {
    const t = await shop(), m = await t.medicine(), a = await t.receive(m, { expiry: "03/2027", packs: 1 }), b = await t.receive(m, { expiry: "12/2028", packs: 1 });
    expect((await t.sale(t.staff, [{ medicineId: m, units: 4, batchId: b }])).status).toBe(200); expect([t.qty(a), t.qty(b)]).toEqual([10, 6]);
    expect((await t.sale(t.staff, [{ medicineId: m, units: 10 }, { medicineId: m, units: 7 }])).body.code).toBe("not_enough_stock");
    expect((await t.sale(t.staff, [{ medicineId: m, units: 10 }, { medicineId: m, units: 6 }])).status).toBe(200); expect([t.qty(a), t.qty(b)]).toEqual([0, 0]);
  });
  it("sells on the last valid day in Kathmandu, and never after it", async () => {
    const t = await shop(), m = await t.medicine(), b = await t.receive(m, { expiry: "01/2027" });
    t.clock.now = new Date("2027-01-31T18:14:00Z"); // 23:59 on 31 January in Kathmandu
    const c = await t.login("staff", "staff-pass-1");
    expect((await t.sale(c, [{ medicineId: m, units: 1, batchId: b }])).status).toBe(200);
    t.clock.now = new Date("2027-01-31T18:15:00Z");
    for (const who of [c, await t.login("owner", "owner-pass-1")]) {
      const direct = await who.post("/sales", { idempotencyKey: t.key(), items: [{ medicineId: m, units: 1, batchId: b }], expectedTotalPaisa: 1000, payments: [{ method: "cash", amountPaisa: 1000 }] });
      expect(direct).toMatchObject({ status: 409, body: { code: "batch_expired" } });
      expect((await who.post("/sales", { idempotencyKey: t.key(), items: [{ medicineId: m, units: 1 }], expectedTotalPaisa: 1000, payments: [{ method: "cash", amountPaisa: 1000 }] })).status).toBe(409);
    }
    expect(t.qty(b)).toBe(99);
  });
  it("two sales at the same moment cannot sell the same last unit", async () => {
    const t = await shop(), m = await t.medicine({ unitsPerPack: 1 }), b = await t.receive(m, { packs: 1 });
    const body = () => ({ idempotencyKey: t.key(), items: [{ medicineId: m, units: 1 }], expectedTotalPaisa: 10000, payments: [{ method: "cash", amountPaisa: 10000 }] });
    const r = await Promise.all([t.staff.post("/sales", body()), t.owner.post("/sales", body()), t.staff.post("/sales", body())]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409, 409]); expect(t.qty(b)).toBe(0); t.consistent();
  });
});

describe("saving a bill", () => {
  it("changes nothing when any part fails", async () => {
    const t = await shop(), a = await t.medicine(), b = await t.medicine(), c = await t.customer(), ba = await t.receive(a), bb = await t.receive(b, { packs: 1 });
    // Break the very last step inside the transaction.
    t.store.sqlite.exec("create trigger fail_cash before insert on cash_movements begin select raise(abort, 'test failure'); end");
    const r = await t.staff.post("/sales", { idempotencyKey: "fail-key-1", customerId: c, items: [{ medicineId: a, units: 5 }, { medicineId: b, units: 5 }], expectedTotalPaisa: 10000, payments: [{ method: "cash", amountPaisa: 4000 }] });
    expect(r.status).toBe(500);
    for (const table of ["sales", "sale_items", "sale_payments", "cash_movements"]) expect(t.store.num(`select count(*) from ${table}`)).toBe(0);
    expect([t.qty(ba), t.qty(bb), await t.balance(c)]).toEqual([100, 10, 0]);
    t.store.sqlite.exec("drop trigger fail_cash");
    expect((await t.sale(t.staff, [{ medicineId: a, units: 1 }])).status).toBe(200);
    expect(t.store.num("select bill_seq from sales")).toBe(1); t.consistent(); // no gap
  });
  it("makes one bill for repeated clicks and refuses a reused key", async () => {
    const t = await shop(), m = await t.medicine(), b = await t.receive(m);
    const body = { idempotencyKey: "same-key-1", items: [{ medicineId: m, units: 3 }], expectedTotalPaisa: 3000, payments: [{ method: "cash", amountPaisa: 3000 }] };
    const r = await Promise.all([1, 2, 3].map(() => t.staff.post("/sales", body)));
    expect(new Set(r.map((x) => x.body.id)).size).toBe(1); expect(t.qty(b)).toBe(97);
    expect((await t.staff.post("/sales", { ...body, items: [{ medicineId: m, units: 4 }] })).body.code).toBe("key_reused");
  });
  it("restarts bill numbers each fiscal year", async () => {
    const t = await shop({ date: "2027-07-16T06:00:00Z" }), m = await t.medicine(); await t.receive(m, { expiry: "12/2029" });
    for (let i = 0; i < 2; i++) await t.sale(t.owner, [{ medicineId: m, units: 1 }]);
    t.clock.now = new Date("2027-07-17T06:00:00Z"); await t.sale(await t.login("owner", "owner-pass-1"), [{ medicineId: m, units: 1 }]);
    expect(t.store.all("select fiscal_year, bill_seq from sales order by id")).toEqual([{ fiscalYear: "2083/84", billSeq: 1 }, { fiscalYear: "2083/84", billSeq: 2 }, { fiscalYear: "2084/85", billSeq: 1 }]);
  });
  it("keeps staff within the discount limit and shares the discount across lines", async () => {
    const t = await shop(), m = await t.medicine(), n = await t.medicine(); await t.receive(m); await t.receive(n, { mrpPackPaisa: 3333 });
    const items = [{ medicineId: m, units: 10 }, { medicineId: n, units: 3 }];
    expect((await t.sale(t.staff, items, { discountPaisa: 600 })).body).toMatchObject({ code: "discount_limit" });
    const r = await t.sale(t.owner, items, { discountPaisa: 600 }), d = (await t.owner.get("/sales/" + r.body.id)).body;
    expect(d.items.reduce((a: number, i: any) => a + i.netPaisa, 0)).toBe(d.sale.totalPaisa); expect(d.sale.totalPaisa).toBe(10000 + 999 - 600);
  });
  it("rounds a bill down to whole rupees when that is turned on", async () => {
    const t = await shop(), m = await t.medicine(); await t.receive(m, { mrpPackPaisa: 9995 });
    const cfg = (await t.owner.get("/settings")).body; await t.owner.put("/settings", { ...cfg, receipt: { ...cfg.receipt, roundToRupee: true } });
    const r = await t.sale(t.staff, [{ medicineId: m, units: 10 }]); expect((await t.staff.get("/sales/" + r.body.id)).body.sale).toMatchObject({ grossPaisa: 9995, roundingPaisa: 95, totalPaisa: 9900 });
  });
  it("needs a prescription, a customer for udharo, and the shown total", async () => {
    const t = await shop(), m = await t.medicine({ prescriptionRequired: true }); await t.receive(m);
    expect((await t.sale(t.staff, [{ medicineId: m, units: 1 }])).body.code).toBe("prescription_needed");
    const items = [{ medicineId: m, units: 1, prescription: { seen: true, prescriber: "Dr. Test", date: "2026-12-26" } }];
    expect((await t.sale(t.staff, items, { credit: true })).body.code).toBe("customer_needed");
    expect((await t.sale(t.staff, items, { expectedTotalPaisa: 1 })).body.code).toBe("total_changed");
    const r = await t.sale(t.staff, items); expect((await t.staff.get("/sales/" + r.body.id)).body.items[0]).toMatchObject({ prescriber: "Dr. Test", prescriptionDate: "2026-12-26" });
  });
  it("keeps old cost and price when prices change, and blocks prices above MRP", async () => {
    const t = await shop(), m = await t.medicine(), b = await t.receive(m, { freePacks: 1 }), r = await t.sale(t.staff, [{ medicineId: m, units: 10 }]);
    expect((await t.owner.put(`/batches/${b}/price`, { mrpPackPaisa: 10000, sellPackPaisa: 10001 })).body.fields).toEqual({ sellPackPaisa: "above_mrp" });
    expect((await t.owner.put(`/batches/${b}/price`, { mrpPackPaisa: 12000, sellPackPaisa: 11000 })).status).toBe(200);
    expect((await t.owner.get("/sales/" + r.body.id)).body.items[0]).toMatchObject({ pricePackPaisa: 10000, mrpPackPaisa: 10000, costPaisa: 7273 });
    expect((await t.staff.post("/quote", { items: [{ medicineId: m, units: 10 }] })).body.totalPaisa).toBe(11000);
  });
  it("pauses sales when the computer date moves back", async () => {
    const t = await shop(), m = await t.medicine(); await t.receive(m); await t.sale(t.staff, [{ medicineId: m, units: 1 }]);
    t.clock.now = new Date("2026-12-20T06:00:00Z"); const c = await t.login("owner", "owner-pass-1");
    expect((await t.sale(c, [{ medicineId: m, units: 1 }])).body.code).toBe("clock_back");
    await c.post("/clock/confirm"); expect((await t.sale(c, [{ medicineId: m, units: 1 }])).status).toBe(200);
  });
  it("cannot change or delete a saved bill, even in the database", async () => {
    const t = await shop(), m = await t.medicine(); await t.receive(m); await t.sale(t.staff, [{ medicineId: m, units: 1 }]);
    for (const q of ["update sales set total_paisa = 1", "delete from sales", "update sale_items set net_paisa = 1", "delete from stock_movements", "delete from audit_log", "update batches set qty_on_hand = -1"]) expect(() => t.store.sqlite.exec(q)).toThrow();
  });
});

describe("udharo, returns and voids", () => {
  it("keeps the right balance through payments, returns and voids", async () => {
    const t = await shop(), m = await t.medicine(), c = await t.customer(), b = await t.receive(m);
    await t.owner.put(`/customers/${c}/opening`, { amountPaisa: 5000 });
    const s1 = await t.sale(t.staff, [{ medicineId: m, units: 20 }], { customerId: c, payments: [{ method: "cash", amountPaisa: 5000 }] }); // 20,000 with 15,000 udharo
    expect(await t.balance(c)).toBe(20000);
    const p = await t.staff.post(`/customers/${c}/payments`, { idempotencyKey: t.key(), amountPaisa: 8000, method: "esewa" }); expect(await t.balance(c)).toBe(12000);
    expect((await t.staff.post(`/customers/${c}/payments`, { idempotencyKey: t.key(), amountPaisa: 12001, method: "cash" })).body.code).toBe("more_than_due");
    const item = (await t.staff.get("/sales/" + s1.body.id)).body.items[0].id;
    await t.staff.post(`/sales/${s1.body.id}/returns`, { idempotencyKey: t.key(), reason: "Not needed", refundMethod: "cash", items: [{ saleItemId: item, units: 5, condition: "sellable" }] });
    expect(await t.balance(c)).toBe(7000); expect(t.qty(b)).toBe(85);
    // 13,000 returned: 7,000 clears the balance, 6,000 is paid back.
    await t.staff.post(`/sales/${s1.body.id}/returns`, { idempotencyKey: t.key(), reason: "Broken", refundMethod: "cash", items: [{ saleItemId: item, units: 13, condition: "damaged" }] });
    expect(await t.balance(c)).toBe(0); expect(t.qty(b)).toBe(85);
    expect(t.store.get("select refund_udharo_paisa a, refund_paid_paisa b from returns order by id desc")).toEqual({ a: 7000, b: 6000 });
    expect((await t.staff.post(`/sales/${s1.body.id}/returns`, { idempotencyKey: t.key(), reason: "x", refundMethod: "cash", items: [{ saleItemId: item, units: 3, condition: "sellable" }] })).body.code).toBe("return_too_many");
    expect((await t.owner.post(`/sales/${s1.body.id}/void`, { reason: "x" })).body.code).toBe("has_returns");
    const s2 = await t.sale(t.staff, [{ medicineId: m, units: 10 }], { customerId: c, credit: true }); expect(await t.balance(c)).toBe(10000);
    expect((await t.staff.post(`/sales/${s2.body.id}/void`, { reason: "x" })).status).toBe(403);
    await t.owner.post(`/sales/${s2.body.id}/void`, { reason: "Wrong customer" }); expect(await t.balance(c)).toBe(0); expect(t.qty(b)).toBe(85);
    expect((await t.owner.post(`/sales/${s2.body.id}/void`, { reason: "x" })).body.code).toBe("already_voided");
    await t.owner.post(`/customer-payments/${p.body.id}/void`, { reason: "Wrong" }); expect(await t.balance(c)).toBe(8000);
    const st = (await t.staff.get("/customers/" + c)).body; expect(st.entries[0].balancePaisa).toBe(8000); t.consistent();
  });
  it("stops late returns by staff but not by the owner", async () => {
    const t = await shop(), m = await t.medicine(); await t.receive(m); const s = await t.sale(t.staff, [{ medicineId: m, units: 2 }]);
    t.clock.now = new Date("2027-01-10T06:00:00Z"); const item = t.store.num("select id from sale_items");
    const go = async (u: string) => (await t.login(u, u + "-pass-1")).post(`/sales/${s.body.id}/returns`, { idempotencyKey: t.key(), reason: "Late", refundMethod: "cash", items: [{ saleItemId: item, units: 1, condition: "sellable" }] });
    expect((await go("staff")).body.code).toBe("return_too_late"); expect((await go("owner")).status).toBe(200);
  });
  it("closes the day with the right expected cash", async () => {
    const t = await shop(), m = await t.medicine(), c = await t.customer(); await t.receive(m);
    await t.staff.post("/cash", { idempotencyKey: t.key(), direction: "in", amountPaisa: 50000, reason: "Opening change" });
    const a = await t.sale(t.staff, [{ medicineId: m, units: 10 }], { payments: [{ method: "cash", amountPaisa: 6000 }, { method: "khalti", amountPaisa: 4000 }] });
    await t.sale(t.staff, [{ medicineId: m, units: 10 }], { customerId: c, credit: true });
    await t.staff.post(`/customers/${c}/payments`, { idempotencyKey: t.key(), amountPaisa: 3000, method: "cash" });
    await t.owner.post(`/suppliers/${t.supplier}/payments`, { idempotencyKey: t.key(), amountPaisa: 2000, method: "cash", fromDrawer: true });
    let d = (await t.staff.get("/closing")).body; expect([d.expectedCashPaisa, d.khaltiPaisa]).toEqual([57000, 4000]);
    await t.owner.post(`/sales/${a.body.id}/void`, { reason: "x" }); d = (await t.staff.get("/closing")).body; expect([d.expectedCashPaisa, d.khaltiPaisa]).toEqual([51000, 0]);
    expect((await t.staff.post("/closing", { countedCashPaisa: 50000, expectedCashPaisa: 51000 })).body.code).toBe("note_needed");
    expect((await t.staff.post("/closing", { countedCashPaisa: 50000, expectedCashPaisa: 51000, note: "Rs 10 short" })).status).toBe(200);
    expect((await t.staff.get("/closing")).body).toMatchObject({ openingCashPaisa: 50000, expectedCashPaisa: 50000, lines: [], history: [] });
  });
});

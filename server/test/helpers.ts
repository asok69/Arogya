import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect } from "vitest";
import { buildApp } from "../src/app.ts";
import { Store } from "../src/store.ts";
import { stockMismatches } from "../src/services/stock.ts";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const c of cleanup.splice(0)) await c(); });
export interface Res { status: number; body: any }
export type Client = { get(u: string): Promise<Res>; post(u: string, b?: unknown): Promise<Res>; put(u: string, b?: unknown): Promise<Res>; raw(u: string, b: Buffer, password?: string): Promise<Res>; cookie: string; csrf: string };

export async function shop(o: { date?: string; licenceKey?: string | null; owner?: boolean } = {}): Promise<Shop> {
  const dir = mkdtempSync(join(tmpdir(), "arogya-test-")), clock = { now: new Date(o.date ?? "2026-12-27T06:00:00Z") };
  const store = new Store(dir, resolve("server/migrations"), () => clock.now);
  const app = await buildApp({ store, licenceKey: o.licenceKey ?? null });
  cleanup.push(async () => { await app.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const send = async (c: Client, method: "GET" | "POST" | "PUT", url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> => {
    const r = await app.inject({ method, url: "/api" + url, headers: { host: "localhost:4780", "x-csrf": c.csrf, cookie: c.cookie, ...headers }, ...(body === undefined ? {} : { payload: body as object }) });
    const set = r.cookies.find((x) => x.name === "arogya_session"); if (set) c.cookie = `arogya_session=${set.value}`;
    let parsed: unknown = r.body; try { parsed = r.json(); } catch { /* CSV or a file */ }
    return { status: r.statusCode, body: parsed };
  };
  const client = (): Client => {
    const c: Client = { cookie: "", csrf: "public", get: (u) => send(c, "GET", u), post: (u, b) => send(c, "POST", u, b ?? {}), put: (u, b) => send(c, "PUT", u, b ?? {}),
      raw: (u, b, p) => send(c, "POST", u, b, { "content-type": "application/octet-stream", ...(p ? { "x-backup-password": encodeURIComponent(p) } : {}) }) };
    return c;
  };
  const login = async (username: string, password: string) => { const c = client(), r = await c.post("/login", { username, password }); expect(r.status).toBe(200); c.csrf = (await c.get("/me")).body.csrf; return c; };
  let n = 0; const key = () => `test-key-${++n}`;
  if (o.owner === false) return { dir, store, app, clock, client, login, key } as never;
  const owner = client(), setup = await owner.post("/setup", { name: "Owner", username: "owner", password: "owner-pass-1" });
  owner.csrf = (await owner.get("/me")).body.csrf;
  await owner.post("/users", { name: "Staff", username: "staff", password: "staff-pass-1", role: "staff" });
  const staff = await login("staff", "staff-pass-1");
  const supplier = (await owner.post("/suppliers", { name: "Test Supplier" })).body.id as number;
  const medicine = async (over: object = {}) => (await owner.post("/medicines", { brandName: "Med " + ++n, strength: "500 mg", form: "tablet", genericName: "Paracetamol", unitsPerPack: 10, ...over })).body.id as number;
  const receive = async (medicineId: number, over: Record<string, unknown> = {}) => {
    const item = { medicineId, batchNo: "B" + ++n, expiry: "12/2027", packs: 10, freePacks: 0, ratePackPaisa: 8000, mrpPackPaisa: 10000, ...over };
    const r = await owner.post("/purchases", { idempotencyKey: key(), supplierId: supplier, supplierBillNo: "S" + n, billDate: "2026-12-01", items: [item], expectedTotalPaisa: item.packs * item.ratePackPaisa });
    expect(r.body).toMatchObject({ repeated: false });
    return store.num("select max(id) from batches");
  };
  const sale = async (c: Client, items: object[], over: Record<string, unknown> = {}) => {
    const q = await c.post("/quote", { items, discountPaisa: over.discountPaisa ?? 0 }), total = q.body.totalPaisa as number;
    return c.post("/sales", { idempotencyKey: key(), items, expectedTotalPaisa: total, payments: total && over.credit !== true ? [{ method: "cash", amountPaisa: total }] : [], ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== "credit")) });
  };
  const qty = (batchId: number) => store.num("select qty_on_hand from batches where id = ?", batchId);
  const customer = async () => (await owner.post("/customers", { name: "Customer " + ++n, phone: "98" })).body.id as number;
  const balance = async (id: number) => (await owner.get("/customers/" + id)).body.customer.balancePaisa as number;
  const consistent = () => expect(stockMismatches(store)).toEqual([]);
  return { dir, store, app, clock, client, login, key, owner, staff, supplier, medicine, receive, sale, qty, customer, balance, consistent, recoveryCode: setup.body.recoveryCode as string };
}

export interface Shop {
  dir: string; store: Store; app: Awaited<ReturnType<typeof buildApp>>; clock: { now: Date }; client(): Client; login(u: string, p: string): Promise<Client>; key(): string;
  owner: Client; staff: Client; supplier: number; medicine(over?: object): Promise<number>; receive(medicineId: number, over?: Record<string, unknown>): Promise<number>;
  sale(c: Client, items: object[], over?: Record<string, unknown>): Promise<Res>; qty(batchId: number): number; customer(): Promise<number>; balance(id: number): Promise<number>; consistent(): void; recoveryCode: string;
}

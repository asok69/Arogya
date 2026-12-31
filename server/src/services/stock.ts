import { eq } from "drizzle-orm";
import { addDays } from "@shared/dates.ts";
import { lineCost } from "@shared/money.ts";
import type { MedicineInput } from "@shared/schemas.ts";
import { AppError, notFound } from "../errors.ts";
import { batches, medicines } from "../db/schema.ts";
import type { Actor, Store } from "../store.ts";
import { audit, getConfig, moveStock, uniqueField } from "./common.ts";

const searchText = (m: { brandName: string; genericName: string; strength: string; form: string; barcode: string | null }) =>
  [m.brandName, m.genericName, m.strength, m.form, m.barcode ?? ""].join(" ").toLowerCase();

const STOCK = `coalesce((select sum(b.qty_on_hand) from batches b where b.medicine_id = m.id and b.expiry_date >= :today), 0)`;
export interface MedicineRow { id: number; brandName: string; genericName: string; strength: string; form: string; manufacturer: string; shelfLocation: string; barcode: string | null; unitsPerPack: number; reorderLevelUnits: number; prescriptionRequired: number; isActive: number; stockUnits: number; nextExpiry: string | null; sellPackPaisa: number | null }

export function searchMedicines(s: Store, q: string, opts: { limit?: number; offset?: number; all?: boolean } = {}) {
  const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const p: Record<string, string | number> = { today: s.today(), limit: opts.limit ?? 20, offset: opts.offset ?? 0 };
  const where = words.map((w, i) => { p["w" + i] = `%${w.replace(/[\\%_]/g, "\\$&")}%`; return `m.search_text like :w${i} escape '\\'`; });
  if (!opts.all) where.push("m.is_active = 1");
  const cond = where.length ? "where " + where.join(" and ") : "";
  // Brands that begin with the text come first. Stock is looked up only for the rows shown.
  p.start = (words[0] ?? "").replace(/[\\%_]/g, "\\$&") + "%"; p.exact = q.trim();
  const rows = s.sqlite.prepare(`
    with m as (select * from medicines m ${cond}
      order by (barcode = :exact) desc, (lower(brand_name) like :start escape '\\') desc, (lower(generic_name) like :start escape '\\') desc, brand_name collate nocase, strength limit :limit offset :offset)
    select m.id, m.brand_name brandName, m.generic_name genericName, m.strength, m.form, m.manufacturer, m.shelf_location shelfLocation, m.barcode,
      m.units_per_pack unitsPerPack, m.reorder_level_units reorderLevelUnits, m.prescription_required prescriptionRequired, m.is_active isActive, ${STOCK} stockUnits,
      (select min(b.expiry_date) from batches b where b.medicine_id = m.id and b.qty_on_hand > 0 and b.expiry_date >= :today) nextExpiry,
      (select b.sell_pack_paisa from batches b where b.medicine_id = m.id and b.qty_on_hand > 0 and b.expiry_date >= :today order by b.expiry_date, b.id limit 1) sellPackPaisa
    from m`).all(p) as MedicineRow[];
  delete p.today; delete p.limit; delete p.offset; delete p.start; delete p.exact;
  const total = opts.limit && opts.limit > 20 ? Number(s.sqlite.prepare(`select count(*) from medicines m ${cond}`).pluck().get(p)) : rows.length;
  return { rows, total };
}

export function createMedicine(s: Store, actor: Actor, input: MedicineInput) {
  return uniqueField(() => s.tx(() => {
    if (input.barcode && s.num("select count(*) from medicines where barcode = ?", input.barcode)) throw new AppError("already_used", 409, {}, { barcode: "already_used" });
    const m = s.db.insert(medicines).values({ ...input, searchText: searchText(input), createdAt: s.nowIso() }).returning({ id: medicines.id }).get();
    audit(s, actor, "medicine.create", "medicines", m.id, undefined, { brandName: input.brandName });
    return m;
  }), "brandName", "medicine_exists");
}
export function editMedicine(s: Store, actor: Actor, id: number, input: MedicineInput) {
  return uniqueField(() => s.tx(() => {
    const old = s.db.select().from(medicines).where(eq(medicines.id, id)).get();
    if (!old) throw notFound();
    if (old.unitsPerPack !== input.unitsPerPack && actor.role !== "owner") throw new AppError("owner_only", 403, {}, { unitsPerPack: "owner_only" });
    if (input.barcode && s.num("select count(*) from medicines where barcode = ? and id <> ?", input.barcode, id)) throw new AppError("already_used", 409, {}, { barcode: "already_used" });
    s.db.update(medicines).set({ ...input, searchText: searchText(input) }).where(eq(medicines.id, id)).run();
    const { searchText: _s, createdAt: _c, id: _i, ...before } = old;
    audit(s, actor, "medicine.change", "medicines", id, before, input);
  }), "brandName", "medicine_exists");
}

export interface BatchRow { id: number; medicineId: number; batchNo: string; expiryDate: string; unitsPerPack: number; mrpPackPaisa: number; sellPackPaisa: number; qtyOnHand: number; supplierName: string | null; supplierId: number | null; costTotalPaisa?: number; unitsReceived?: number }
export function medicineDetails(s: Store, id: number, showCost: boolean) {
  const medicine = s.db.select().from(medicines).where(eq(medicines.id, id)).get();
  if (!medicine) throw notFound();
  const list = s.all<BatchRow>(`select b.id, b.medicine_id, b.batch_no, b.expiry_date, b.units_per_pack, b.mrp_pack_paisa, b.sell_pack_paisa, b.qty_on_hand, b.supplier_id, p.name supplier_name
    ${showCost ? ", b.cost_total_paisa, b.units_received" : ""} from batches b left join suppliers p on p.id = b.supplier_id where b.medicine_id = ? order by b.qty_on_hand = 0, b.expiry_date, b.id limit 200`, id);
  const movements = s.all(`select v.id, v.created_at, v.type, v.qty_units, v.ref_type, v.ref_id, v.reason, b.batch_no, u.name user_name from stock_movements v
    join batches b on b.id = v.batch_id join users u on u.id = v.user_id where b.medicine_id = ? order by v.id desc limit 100`, id);
  const { searchText: _s, ...m } = medicine;
  return { medicine: m, batches: list, movements, today: s.today() };
}
export function sameGeneric(s: Store, id: number) {
  const m = s.db.select().from(medicines).where(eq(medicines.id, id)).get();
  if (!m?.genericName) return [];
  return s.sqlite.prepare(`select m.id, m.brand_name brandName, m.strength, m.form, m.shelf_location shelfLocation, m.units_per_pack unitsPerPack, ${STOCK} stockUnits from medicines m
    where lower(m.generic_name) = lower(:g) and lower(m.strength) = lower(:st) and lower(m.form) = lower(:f) and m.id <> :id and m.is_active = 1 and ${STOCK} > 0 order by m.brand_name limit 10`)
    .all({ g: m.genericName, st: m.strength, f: m.form, id, today: s.today() });
}
export function changeBatchPrice(s: Store, actor: Actor, id: number, input: { mrpPackPaisa: number; sellPackPaisa: number }) {
  s.tx(() => {
    const b = s.db.select().from(batches).where(eq(batches.id, id)).get();
    if (!b) throw notFound();
    s.db.update(batches).set(input).where(eq(batches.id, id)).run();
    audit(s, actor, "price.change", "batches", id, { mrpPackPaisa: b.mrpPackPaisa, sellPackPaisa: b.sellPackPaisa }, input);
  });
}
export function adjustStock(s: Store, actor: Actor, input: { batchId: number; type: "adjustment" | "disposal"; units: number; reason: string }) {
  s.tx(() => {
    const b = s.db.select().from(batches).where(eq(batches.id, input.batchId)).get();
    if (!b) throw notFound();
    const units = input.type === "disposal" ? -Math.abs(input.units) : input.units;
    moveStock(s, actor, { batchId: b.id, units, type: input.type, refType: "manual", refId: null, reason: input.reason });
    audit(s, actor, "stock." + input.type, "batches", b.id, { qtyOnHand: b.qtyOnHand }, { qtyOnHand: b.qtyOnHand + units, reason: input.reason });
  });
}

export interface ExpiryRow { batchId: number; medicineId: number; brandName: string; strength: string; form: string; batchNo: string; expiryDate: string; qtyOnHand: number; unitsPerPack: number; supplierId: number | null; supplierName: string | null; costPaisa?: number }
export interface StockFilter { q?: string; show?: string; category?: string; sort?: string; offset?: number; limit?: number }
/** The Stock page. Unlike the search box, it can filter and sort by stock, which needs the stock of every medicine. */
export function listMedicines(s: Store, f: StockFilter = {}): { rows: (MedicineRow & { category: string })[]; total: number; categories: string[] } {
  const p: Record<string, string | number> = { today: s.today(), limit: f.limit ?? 50, offset: f.offset ?? 0 };
  const where = (f.q ?? "").toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0, 6).map((w, i) => { p["w" + i] = `%${w.replace(/[\\%_]/g, "\\$&")}%`; return `m.search_text like :w${i} escape '\\'`; });
  if (f.category) { p.category = f.category; where.push("m.category = :category"); }
  const show = ({ in: "where stockUnits > 0", low: "where isActive = 1 and reorderLevelUnits > 0 and stockUnits <= reorderLevelUnits", out: "where isActive = 1 and stockUnits = 0", rx: "where prescriptionRequired = 1", unused: "where isActive = 0" } as Record<string, string>)[f.show ?? ""] ?? "";
  const order = ({ less: "stockUnits, ", more: "stockUnits desc, ", expiry: "nextExpiry is null, nextExpiry, ", cheap: "sellPackPaisa is null, sellPackPaisa, ", dear: "sellPackPaisa desc, " } as Record<string, string>)[f.sort ?? ""] ?? "";
  const list = `with x as (select m.id, m.brand_name brandName, m.generic_name genericName, m.strength, m.form, m.manufacturer, m.category, m.shelf_location shelfLocation, m.barcode, m.units_per_pack unitsPerPack, m.reorder_level_units reorderLevelUnits, m.prescription_required prescriptionRequired, m.is_active isActive, ${STOCK} stockUnits,
      (select min(b.expiry_date) from batches b where b.medicine_id = m.id and b.qty_on_hand > 0 and b.expiry_date >= :today) nextExpiry,
      (select b.sell_pack_paisa from batches b where b.medicine_id = m.id and b.qty_on_hand > 0 and b.expiry_date >= :today order by b.expiry_date, b.id limit 1) sellPackPaisa
    from medicines m ${where.length ? "where " + where.join(" and ") : ""})`;
  const rows = s.sqlite.prepare(`${list} select *, count(*) over () total from x ${show} order by ${order}brandName collate nocase, strength limit :limit offset :offset`).all(p) as (MedicineRow & { category: string; total: number })[];
  return { rows: rows.map(({ total: _t, ...r }) => r), total: rows[0]?.total ?? 0, categories: s.all<{ c: string }>("select distinct category c from medicines where category <> '' order by category collate nocase").map((x) => x.c) };
}

export function expiryList(s: Store, showCost: boolean): ExpiryRow[] {
  const until = addDays(s.today(), getConfig(s).alerts.expiryDays[2]);
  const rows = s.all<ExpiryRow & { costTotalPaisa?: number; unitsReceived?: number }>(`select b.id batch_id, m.id medicine_id, m.brand_name, m.strength, m.form, b.batch_no, b.expiry_date, b.qty_on_hand, b.units_per_pack, b.supplier_id, p.name supplier_name
    ${showCost ? ", b.cost_total_paisa, b.units_received" : ""} from batches b join medicines m on m.id = b.medicine_id left join suppliers p on p.id = b.supplier_id
    where b.qty_on_hand > 0 and b.expiry_date <= ? order by p.name is null, p.name, b.expiry_date limit 2000`, until);
  return rows.map(({ costTotalPaisa, unitsReceived, ...r }) => (showCost ? { ...r, costPaisa: lineCost(costTotalPaisa!, r.qtyOnHand, unitsReceived!) } : r));
}
export function reorderList(s: Store) {
  return s.sqlite.prepare(`select * from (select m.id, m.brand_name brandName, m.strength, m.form, m.manufacturer, m.units_per_pack unitsPerPack, m.reorder_level_units reorderLevelUnits, ${STOCK} stockUnits,
      (select p.name from batches b join suppliers p on p.id = b.supplier_id where b.medicine_id = m.id order by b.id desc limit 1) supplierName
    from medicines m where m.is_active = 1 and m.reorder_level_units > 0) where stockUnits <= reorderLevelUnits order by stockUnits * 1.0 / reorderLevelUnits, brandName limit 2000`).all({ today: s.today() });
}
/** Batches whose stock differs from the sum of their movements. It must always be empty. */
export const stockMismatches = (s: { all: Store["all"] }) =>
  s.all<{ id: number }>(`select b.id from batches b left join (select batch_id, sum(qty_units) q from stock_movements group by batch_id) v on v.batch_id = b.id where b.qty_on_hand <> coalesce(v.q, 0)`);

import { parseCsv, toCsv } from "@shared/csv.ts";
import { parseExpiry } from "@shared/dates.ts";
import { parseRs } from "@shared/money.ts";
import { medicineInput, type MedicineInput } from "@shared/schemas.ts";
import { AppError } from "../errors.ts";
import { batches, suppliers } from "../db/schema.ts";
import type { Actor, Store } from "../store.ts";
import { audit, moveStock } from "./common.ts";
import { createMedicine } from "./stock.ts";

const MEDICINE_COLUMNS = ["brand_name", "generic_name", "strength", "form", "manufacturer", "category", "barcode", "units_per_pack", "reorder_level", "prescription_required"];
const STOCK_COLUMNS = ["shelf_location", "supplier", "batch_no", "expiry", "quantity_units", "cost_per_pack", "mrp_per_pack"];
export const template = () => toCsv([[...MEDICINE_COLUMNS, ...STOCK_COLUMNS]]);

/** For another shop: no stock, prices, shelf locations, customers or sales. */
export function exportMedicines(s: Store) {
  const rows = s.sqlite.prepare("select brand_name, generic_name, strength, form, manufacturer, category, barcode, units_per_pack, reorder_level_units, iif(prescription_required, 'yes', 'no') from medicines where is_active = 1 order by brand_name").raw().all() as unknown[][];
  return toCsv([MEDICINE_COLUMNS, ...rows]);
}

export interface RowProblem { row: number; column: string; code: string }
const YES = new Set(["yes", "y", "1", "true"]), NO = new Set(["no", "n", "0", "false", ""]);

/** Checks every row, then saves all of them or none. A medicine may repeat, once for each batch. */
export function importCsv(s: Store, actor: Actor, csv: string, dryRun: boolean): { problems: RowProblem[]; medicines: number; batches: number } {
  const [head = [], ...lines] = parseCsv(csv);
  const names = head.map((h) => h.toLowerCase().replace(/\s+/g, "_")), problems: RowProblem[] = [];
  const missing = ["brand_name", "units_per_pack"].filter((c) => !names.includes(c));
  if (missing.length) throw new AppError("csv_columns", 400, { columns: missing.join(", ") });
  if (lines.length > 20_000) throw new AppError("csv_too_long", 400, { max: 20000 });
  const identity = (m: { brandName: string; strength: string; form: string; manufacturer: string }) => [m.brandName, m.strength, m.form, m.manufacturer].map((x) => x.toLowerCase()).join("|");
  const known = new Map<string, { id: number | null; pack: number }>(s.all<{ id: number; brandName: string; strength: string; form: string; manufacturer: string; unitsPerPack: number }>("select id, brand_name, strength, form, manufacturer, units_per_pack from medicines").map((m) => [identity(m), { id: m.id, pack: m.unitsPerPack }]));
  const barcodes = new Set(s.all<{ barcode: string }>("select barcode from medicines where barcode is not null").map((x) => x.barcode));
  const seenBatch = new Set(s.all<{ k: string }>("select medicine_id || '|' || lower(batch_no) k from batches where purchase_item_id is null").map((x) => x.k));
  const plan: { key: string; medicine: MedicineInput; isNew: boolean; batch: { batchNo: string; expiry: string; units: number; cost: number; mrp: number; supplier: string } | null }[] = [];

  lines.forEach((cells, n) => {
    if (cells.every((c) => c === "")) return;
    const row = n + 2, v = (c: string) => cells[names.indexOf(c)] ?? "", before = problems.length;
    const bad = (column: string, code: string) => problems.push({ row, column, code });
    const whole = (c: string, min: number) => { const t = v(c); if (!/^\d+$/.test(t) || Number(t) < min) { bad(c, "whole_number"); return min; } return Number(t); };
    const money = (c: string) => { const p = parseRs(v(c)); if (p === null) { bad(c, "money"); return 0; } return p; };
    const rx = v("prescription_required").toLowerCase();
    if (!YES.has(rx) && !NO.has(rx)) bad("prescription_required", "yes_no");
    const parsed = medicineInput.safeParse({
      brandName: v("brand_name"), genericName: v("generic_name"), strength: v("strength"), form: v("form"), manufacturer: v("manufacturer"), category: v("category"),
      shelfLocation: v("shelf_location"), barcode: v("barcode") || null, unitsPerPack: whole("units_per_pack", 1), reorderLevelUnits: v("reorder_level") ? whole("reorder_level", 0) : 0, prescriptionRequired: YES.has(rx),
    });
    if (!parsed.success) { for (const i of parsed.error.issues) bad(String(i.path[0]).replace(/[A-Z]/g, (c) => "_" + c.toLowerCase()), i.message === "required" ? "required" : "invalid"); return; }
    const m = parsed.data, key = identity(m), old = known.get(key);
    if (old && old.pack !== m.unitsPerPack) bad("units_per_pack", "pack_differs");
    if (!old && m.barcode) { if (barcodes.has(m.barcode)) bad("barcode", "already_used"); barcodes.add(m.barcode); }
    let batch: (typeof plan)[number]["batch"] = null;
    if (["batch_no", "expiry", "quantity_units", "cost_per_pack", "mrp_per_pack"].some((c) => v(c) !== "")) {
      if (!v("batch_no")) bad("batch_no", "required");
      const expiry = parseExpiry(v("expiry"));
      if (!expiry) bad("expiry", "expiry"); else if (expiry < s.today()) bad("expiry", "batch_expired_field");
      const units = whole("quantity_units", 1), mrp = money("mrp_per_pack"), costPack = money("cost_per_pack");
      if (mrp === 0) bad("mrp_per_pack", "min_one");
      const k = `${old?.id ?? key}|${v("batch_no").toLowerCase()}`;
      if (seenBatch.has(k)) bad("batch_no", "batch_repeated");
      seenBatch.add(k);
      batch = { batchNo: v("batch_no"), expiry: expiry ?? "", units, mrp, cost: Math.round((costPack * units) / m.unitsPerPack), supplier: v("supplier") };
    } else if (old) bad("brand_name", "medicine_exists");
    if (!old) known.set(key, { id: null, pack: m.unitsPerPack });
    if (problems.length === before) plan.push({ key, medicine: m, isNew: !old, batch });
  });

  const result = { problems: problems.slice(0, 200), medicines: plan.filter((p) => p.isNew).length, batches: plan.filter((p) => p.batch).length };
  if (problems.length || dryRun) return result;
  if (!plan.length) throw new AppError("csv_empty", 400);
  s.tx(() => {
    for (const p of plan) {
      const k = known.get(p.key)!;
      k.id ??= createMedicine(s, actor, p.medicine).id;
      if (!p.batch) continue;
      const b = p.batch, now = s.nowIso();
      const supplierId = b.supplier ? (s.get<{ id: number }>("select id from suppliers where name = ? collate nocase", b.supplier)?.id
        ?? s.db.insert(suppliers).values({ name: b.supplier, phone: "", address: "", pan: "", createdAt: now }).returning({ id: suppliers.id }).get().id) : null;
      const r = s.db.insert(batches).values({ medicineId: k.id, supplierId, batchNo: b.batchNo, expiryDate: b.expiry, unitsPerPack: p.medicine.unitsPerPack, mrpPackPaisa: b.mrp, sellPackPaisa: b.mrp, unitsReceived: b.units, costTotalPaisa: b.cost, createdAt: now }).returning({ id: batches.id }).get();
      moveStock(s, actor, { batchId: r.id, units: b.units, type: "opening", refType: "import", refId: null });
    }
    audit(s, actor, "data.import", "medicines", null, undefined, { medicines: result.medicines, batches: result.batches });
  });
  return result;
}

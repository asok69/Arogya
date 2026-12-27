import { AppError } from "../errors.ts";
import { auditLog, cashMovements, settings, stockMovements } from "../db/schema.ts";
import { sha256, type Actor, type Store } from "../store.ts";
import { configSchema, type Config } from "@shared/schemas.ts";

export function audit(s: Store, actor: Actor | null, action: string, entity: string, entityId: number | null, before?: unknown, after?: unknown) {
  s.db.insert(auditLog).values({
    userId: actor?.id ?? null, action, entity, entityId, createdAt: s.nowIso(),
    beforeJson: before === undefined ? null : JSON.stringify(before), afterJson: after === undefined ? null : JSON.stringify(after),
  }).run();
}

type MoveType = (typeof stockMovements.$inferInsert)["type"];
export function moveStock(s: Store, actor: Actor, m: { batchId: number; units: number; type: MoveType; refType: string; refId: number | null; reason?: string }) {
  try {
    s.db.insert(stockMovements).values({ batchId: m.batchId, qtyUnits: m.units, type: m.type, refType: m.refType, refId: m.refId, reason: m.reason ?? null, createdAt: s.nowIso(), userId: actor.id }).run();
  } catch (e) {
    if (String((e as { cause?: Error }).cause?.message ?? e).includes("batches_never_negative")) throw new AppError("not_enough_stock");
    throw e;
  }
}

type Cash = typeof cashMovements.$inferInsert;
export function moveCash(s: Store, actor: Actor, m: Pick<Cash, "method" | "type" | "amountPaisa"> & Partial<Cash>) {
  if (m.amountPaisa !== 0) s.db.insert(cashMovements).values({ ...m, createdAt: s.nowIso(), createdBy: actor.id }).run();
}

/** Runs `create` once for each key. A repeat returns the first result; the same key with other contents is refused. */
export function once(s: Store, table: string, key: string, input: unknown, create: (hash: string) => number): { id: number; repeated: boolean } {
  const hash = sha256(JSON.stringify(input));
  return s.tx(() => {
    const old = s.get<{ id: number; requestHash: string }>(`select id, request_hash from ${table} where idempotency_key = ?`, key);
    if (old && old.requestHash !== hash) throw new AppError("key_reused");
    return old ? { id: old.id, repeated: true } : { id: create(hash), repeated: false };
  });
}

export function readSetting<T>(s: Store, key: string): T | null {
  const r = s.get<{ valueJson: string }>("select value_json from settings where key = ?", key);
  return r ? (JSON.parse(r.valueJson) as T) : null;
}
export function writeSetting(s: Store, key: string, value: unknown) {
  const valueJson = JSON.stringify(value);
  s.db.insert(settings).values({ key, valueJson }).onConflictDoUpdate({ target: settings.key, set: { valueJson } }).run();
}
export const getConfig = (s: Store): Config => configSchema.parse(readSetting(s, "config") ?? {});
export function saveConfig(s: Store, actor: Actor, next: Config) {
  s.tx(() => { audit(s, actor, "settings.change", "settings", null, getConfig(s), next); writeSetting(s, "config", next); });
}

/** The shop's own logo for receipts. The browser shrinks it and always sends a PNG. */
export function setLogo(s: Store, actor: Actor, image: string | null) {
  if (image !== null) {
    const b = Buffer.from(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(image)?.[1] ?? "", "base64");
    const isPng = b.length > 33 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && b.toString("latin1", 12, 16) === "IHDR";
    if (!isPng || b.length > 600_000 || b.readUInt32BE(16) > 1000 || b.readUInt32BE(20) > 1000) throw new AppError("image_unusable", 400);
    image = b.toString("base64");
  }
  s.tx(() => { writeSetting(s, "logo", image && { png: image, version: sha256(image).slice(0, 12) }); audit(s, actor, image ? "logo.change" : "logo.remove", "settings", null); });
}
export const getLogo = (s: Store) => readSetting<{ png: string; version: string }>(s, "logo");

/** A computer date earlier than the last bill could make expired medicine look valid. */
export function clockProblem(s: Store): string | null {
  const last = s.get<{ d: string | null }>("select max(business_date) d from sales")?.d;
  return last && last > s.today() && readSetting<string>(s, "clock_confirmed") !== s.today() ? last : null;
}
export function confirmClock(s: Store, actor: Actor) {
  s.tx(() => { audit(s, actor, "clock.confirm", "settings", null, undefined, { today: s.today() }); writeSetting(s, "clock_confirmed", s.today()); });
}
/** Turns a "unique" database error into a message beside the right field. */
export function uniqueField<T>(work: () => T, field: string, code = "already_used"): T {
  try { return work(); }
  catch (e) {
    if (/UNIQUE constraint/.test(String((e as { cause?: Error }).cause?.message ?? e))) throw new AppError(code, 409, {}, { [field]: code });
    throw e;
  }
}

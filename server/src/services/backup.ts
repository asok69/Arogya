import Database from "better-sqlite3";
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { AppError } from "../errors.ts";
import { migrationCount, type Actor, type Store } from "../store.ts";
import { audit, getConfig, readSetting, writeSetting } from "./common.ts";

/* File: magic line, one JSON header line, then the gzipped database (AES-256-GCM when a password is set). */
const MAGIC = "AROGYA-BACKUP-1", EXT = ".arogya-backup", KEEP = 30;
interface Header { createdAt: string; sha256: string; encryption?: { salt: string; iv: string; tag: string } }
interface StoredKey { salt: string; key: string }
const derive = (password: string, salt: Buffer) => scryptSync(password.normalize("NFKC"), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 });

export function setBackupPassword(s: Store, actor: Actor, password: string | null) {
  let value: StoredKey | null = null;
  if (password) { const salt = randomBytes(16); value = { salt: salt.toString("base64"), key: derive(password, salt).toString("base64") }; }
  s.tx(() => { writeSetting(s, "backup_key", value); audit(s, actor, password ? "backup.password_set" : "backup.password_removed", "settings", null); });
}

export function makeBackup(s: Store): Buffer {
  const tmp = join(s.dataDir, `tmp-${randomBytes(6).toString("hex")}.sqlite`);
  try {
    s.sqlite.prepare("VACUUM INTO ?").run(tmp); // SQLite's own consistent snapshot, safe while the shop is working
    let body: Buffer = gzipSync(readFileSync(tmp));
    const header: Header = { createdAt: s.nowIso(), sha256: "" };
    const stored = readSetting<StoredKey>(s, "backup_key");
    if (stored) {
      const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", Buffer.from(stored.key, "base64"), iv);
      body = Buffer.concat([c.update(body), c.final()]);
      header.encryption = { salt: stored.salt, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64") };
    }
    header.sha256 = createHash("sha256").update(body).digest("hex");
    return Buffer.concat([Buffer.from(`${MAGIC}\n${JSON.stringify(header)}\n`), body]);
  } finally { rmSync(tmp, { force: true }); }
}

export const localFolder = (s: Store) => join(s.dataDir, "backups");
export function checkFolder(folder: string) {
  if (!folder) return;
  try { if (!isAbsolute(folder) || !statSync(folder).isDirectory()) throw new Error(); accessSync(folder, constants.W_OK); }
  catch { throw new AppError("folder_unusable", 409, {}, { "backup.folder": "folder_unusable" }); }
}
/** Always keeps a copy on this computer, and one in the owner's folder when it is set. */
export function backupNow(s: Store, kind: "manual" | "daily") {
  const file = `arogya-${kind}-${s.nowIso().slice(0, 19).replace(/[:T]/g, "-")}${EXT}`, data = makeBackup(s);
  const folder = getConfig(s).backup.folder;
  const write = (dir: string) => {
    const tmp = join(dir, file + ".part");
    writeFileSync(tmp, data);
    if (!readFileSync(tmp).equals(data)) throw new Error("backup copy does not match");
    renameSync(tmp, join(dir, file));
    if (kind === "daily") for (const old of readdirSync(dir).filter((f) => f.startsWith("arogya-daily-") && f.endsWith(EXT)).sort().slice(0, -KEEP)) rmSync(join(dir, old), { force: true });
  };
  mkdirSync(localFolder(s), { recursive: true });
  write(localFolder(s));
  if (folder) {
    try { checkFolder(folder); write(folder); }
    catch { writeSetting(s, "backup_error", s.nowIso()); throw new AppError("backup_folder_failed", 409, { folder }); }
  }
  writeSetting(s, "backup_error", null);
  writeSetting(s, "last_backup", { at: s.nowIso(), file });
  return { file };
}
export function dailyBackup(s: Store): boolean {
  const last = readSetting<{ at: string }>(s, "last_backup");
  if (s.num("select count(*) from users") === 0 || (last && s.now().getTime() - Date.parse(last.at) < 20 * 3600_000)) return false;
  backupNow(s, "daily"); return true;
}
export function listBackups(s: Store) {
  const dirs = [localFolder(s), getConfig(s).backup.folder].filter((d) => d && existsSync(d));
  const seen = new Map<string, { file: string; size: number; at: string }>();
  for (const d of dirs) try { for (const f of readdirSync(d)) if (f.endsWith(EXT)) { const st = statSync(join(d, f)); seen.set(f, { file: f, size: st.size, at: st.mtime.toISOString() }); } } catch { /* an unplugged drive is reported by the next backup */ }
  return { files: [...seen.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60), last: readSetting(s, "last_backup"), error: readSetting(s, "backup_error"), encrypted: !!readSetting(s, "backup_key"), localFolder: localFolder(s) };
}
export function readBackup(s: Store, file: string): Buffer {
  if (basename(file) !== file || !file.endsWith(EXT)) throw new AppError("not_found", 404);
  for (const d of [localFolder(s), getConfig(s).backup.folder]) if (d && existsSync(join(d, file))) return readFileSync(join(d, file));
  throw new AppError("not_found", 404);
}

function unpack(data: Buffer, password: string | undefined): Buffer {
  const bad = new AppError("backup_damaged", 400);
  const a = data.indexOf(10), b = data.indexOf(10, a + 1);
  if (a < 0 || b < 0 || data.subarray(0, a).toString() !== MAGIC) throw bad;
  let header: Header;
  try { header = JSON.parse(data.subarray(a + 1, b).toString()); } catch { throw bad; }
  let body = data.subarray(b + 1);
  if (createHash("sha256").update(body).digest("hex") !== header.sha256) throw bad;
  if (header.encryption) {
    if (!password) throw new AppError("backup_password_needed", 400, {}, { password: "backup_password_needed" });
    const e = header.encryption, d = createDecipheriv("aes-256-gcm", derive(password, Buffer.from(e.salt, "base64")), Buffer.from(e.iv, "base64"));
    d.setAuthTag(Buffer.from(e.tag, "base64"));
    try { body = Buffer.concat([d.update(body), d.final()]); } catch { throw new AppError("backup_password_wrong", 400, {}, { password: "backup_password_wrong" }); }
  }
  try { return gunzipSync(body); } catch { throw bad; }
}

/** Checks the backup completely before touching the current data, and saves the current data first. */
export function restore(s: Store, actor: Actor | null, data: Buffer, password?: string) {
  const tmp = join(s.dataDir, `restore-${randomBytes(6).toString("hex")}.sqlite`);
  try {
    writeFileSync(tmp, unpack(data, password));
    const t = new Database(tmp);
    try {
      const wanted = readMigrationFiles({ migrationsFolder: s.migrationsFolder }).length, has = migrationCount(t);
      if (has > wanted) throw new AppError("backup_newer", 400);
      const wrong = t.prepare("select b.id from batches b left join (select batch_id, sum(qty_units) q from stock_movements group by batch_id) v on v.batch_id = b.id where b.qty_on_hand <> coalesce(v.q, 0)").all();
      if (has === 0 || t.pragma("integrity_check", { simple: true }) !== "ok" || (t.pragma("foreign_key_check") as unknown[]).length || wrong.length) throw new AppError("backup_damaged", 400);
      t.pragma("journal_mode = DELETE");
    } catch (e) { throw e instanceof AppError ? e : new AppError("backup_damaged", 400); } finally { t.close(); }
    if (s.num("select count(*) from users") > 0) backupLocalOnly(s);
    s.replaceWith(tmp);
    s.sqlite.prepare("delete from sessions").run();
    audit(s, null, "backup.restore", "database", null, undefined, { by: actor?.name ?? "first-time setup" });
  } finally { for (const x of ["", "-wal", "-shm", "-journal"]) rmSync(tmp + x, { force: true }); }
}
function backupLocalOnly(s: Store) {
  mkdirSync(localFolder(s), { recursive: true });
  writeFileSync(join(localFolder(s), `arogya-before-restore-${s.nowIso().slice(0, 19).replace(/[:T]/g, "-")}${EXT}`), makeBackup(s));
}

import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { kathmanduDate } from "@shared/dates.ts";

export interface Actor { id: number; role: "owner" | "staff"; name: string }
type Param = string | number | null;

const camel = new Map<string, string>();
const toCamel = (k: string) => {
  let v = camel.get(k);
  if (!v) camel.set(k, (v = k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())));
  return v;
};
const row = <T>(r: unknown): T => Object.fromEntries(Object.entries(r as object).map(([k, v]) => [toCamel(k), v])) as T;

export function openSqlite(file: string): Database.Database {
  const s = new Database(file);
  s.pragma("journal_mode = WAL");
  s.pragma("foreign_keys = ON");
  s.pragma("synchronous = FULL"); // a power cut must not lose a saved bill
  s.pragma("busy_timeout = 5000");
  return s;
}

/** The open database, with the few helpers the services need. */
export class Store {
  sqlite!: Database.Database;
  db!: BetterSQLite3Database;
  constructor(
    readonly dataDir: string,
    readonly migrationsFolder: string,
    readonly now: () => Date = () => new Date(),
    readonly version = "dev",
  ) {
    mkdirSync(join(dataDir, "backups"), { recursive: true });
    this.open();
  }
  get file() { return join(this.dataDir, "arogya.sqlite"); }

  open() {
    const isNew = !existsSync(this.file);
    this.sqlite = openSqlite(this.file);
    this.db = drizzle(this.sqlite, { casing: "snake_case" });
    const wanted = readMigrationFiles({ migrationsFolder: this.migrationsFolder }).length;
    const done = isNew ? 0 : migrationCount(this.sqlite);
    if (done > wanted) { this.sqlite.close(); throw new Error("This database was made by a newer version of Arogya. Install the newer version."); }
    // A copy is made before every update, even one that does not change the database. The last five are kept.
    const versionFile = join(this.dataDir, "version.txt"), before = existsSync(versionFile) ? readFileSync(versionFile, "utf8") : "";
    if (done > 0 && (done < wanted || before !== this.version)) {
      const dir = join(this.dataDir, "backups");
      mkdirSync(dir, { recursive: true });
      this.sqlite.prepare("VACUUM INTO ?").run(join(dir, `before-update-${this.now().toISOString().replace(/[:.]/g, "-")}.sqlite`));
      for (const f of readdirSync(dir).filter((x) => x.startsWith("before-update-")).sort().slice(0, -5)) rmSync(join(dir, f));
    }
    if (done < wanted) migrate(this.db, { migrationsFolder: this.migrationsFolder });
    writeFileSync(versionFile, this.version);
  }
  close() { if (this.sqlite.open) this.sqlite.close(); }

  /** Swap in a checked database file. The old one is put back if the new one does not open. */
  replaceWith(newFile: string) {
    const old = this.file + ".old";
    this.sqlite.pragma("wal_checkpoint(TRUNCATE)");
    this.close();
    for (const x of ["-wal", "-shm"]) rmSync(this.file + x, { force: true });
    rmSync(old, { force: true });
    renameSync(this.file, old);
    try { renameSync(newFile, this.file); this.open(); }
    catch (e) {
      this.close();
      for (const x of ["", "-wal", "-shm"]) rmSync(this.file + x, { force: true });
      renameSync(old, this.file); this.open(); throw e;
    }
    rmSync(old, { force: true });
  }

  all<T>(query: string, ...params: Param[]): T[] { return this.sqlite.prepare(query).all(...params).map((r) => row<T>(r)); }
  get<T>(query: string, ...params: Param[]): T | undefined { const r = this.sqlite.prepare(query).get(...params); return r ? row<T>(r) : undefined; }
  num(query: string, ...params: Param[]): number { return Number(this.sqlite.prepare(query).pluck().get(...params) ?? 0); }
  /** Takes the write lock first, so checks and changes cannot be separated by another sale. */
  tx<T>(work: () => T): T { return this.sqlite.inTransaction ? work() : this.sqlite.transaction(work).immediate(); }

  nowIso() { return this.now().toISOString(); }
  today() { return kathmanduDate(this.now()); }
}

export function migrationCount(s: Database.Database): number {
  const has = s.prepare("select 1 from sqlite_master where name = '__drizzle_migrations'").get();
  return has ? Number(s.prepare("select count(*) from __drizzle_migrations").pluck().get()) : 0;
}
export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

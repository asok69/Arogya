import { execFileSync } from "node:child_process";
import { createHash, verify } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hostname, networkInterfaces } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { dateText } from "@shared/schemas.ts";
import { AppError } from "../errors.ts";
import type { Actor, Store } from "../store.ts";
import { audit, getConfig } from "./common.ts";

export const licenceData = z.object({ licenceId: z.string().min(1), shopName: z.string().trim().min(1).max(120), computerId: z.string(), issuedOn: dateText, expiresOn: dateText.nullable() });
export type LicenceData = z.infer<typeof licenceData>;
/** The signature covers the exact text of `data`, so nothing can be reordered or changed. */
const licenceFile = z.object({ data: z.string(), signature: z.string() });

let cachedId: string | undefined;
export function computerId(): string {
  if (cachedId) return cachedId;
  let raw = "";
  try {
    if (process.platform === "win32") raw = /MachineGuid\s+REG_SZ\s+(\S+)/.exec(execFileSync("reg", ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"], { encoding: "utf8", windowsHide: true }))?.[1] ?? "";
    else if (existsSync("/etc/machine-id")) raw = readFileSync("/etc/machine-id", "utf8").trim();
  } catch { /* use the fallback */ }
  if (!raw) raw = hostname() + Object.values(networkInterfaces()).flat().map((n) => n?.mac).filter((m) => m && m !== "00:00:00:00:00:00").sort()[0];
  const hex = createHash("sha256").update("arogya:" + raw).digest("hex").toUpperCase().slice(0, 16);
  return (cachedId = hex.match(/.{4}/g)!.join("-"));
}

export type LicenceState = "not_enforced" | "valid" | "missing" | "invalid" | "wrong_computer" | "expired";
export interface LicenceStatus { state: LicenceState; computerId: string; licence: LicenceData | null }
const file = (s: Store) => join(s.dataDir, "licence.arogya-licence");

function check(s: Store, key: string, text: string): LicenceStatus {
  const id = computerId(), out = (state: LicenceState, licence: LicenceData | null = null) => ({ state, computerId: id, licence });
  try {
    const f = licenceFile.parse(JSON.parse(text));
    if (!verify(null, Buffer.from(f.data), key, Buffer.from(f.signature, "base64"))) return out("invalid");
    const data = licenceData.parse(JSON.parse(f.data));
    if (data.computerId !== id) return out("wrong_computer", data);
    return out(data.expiresOn && data.expiresOn < s.today() ? "expired" : "valid", data);
  } catch { return out("invalid"); }
}
/** `key` is null only in a development copy that has no public key yet. Installers cannot be built without one. */
export function licenceStatus(s: Store, key: string | null): LicenceStatus {
  if (!key) return { state: "not_enforced", computerId: computerId(), licence: null };
  return existsSync(file(s)) ? check(s, key, readFileSync(file(s), "utf8")) : { state: "missing", computerId: computerId(), licence: null };
}
export function installLicence(s: Store, actor: Actor, key: string | null, text: string): LicenceStatus {
  if (!key) throw new AppError("licence_not_enforced");
  const r = check(s, key, text);
  if (r.state !== "valid") throw new AppError("licence_" + r.state, 400);
  writeFileSync(file(s), text);
  audit(s, actor, "licence.install", "licence", null, undefined, r.licence);
  return r;
}
export function requireLicence(s: Store, key: string | null) {
  const { state } = licenceStatus(s, key);
  if (state !== "valid" && state !== "not_enforced") throw new AppError("licence_" + state, 403);
}
export const shopName = (s: Store, key: string | null) => licenceStatus(s, key).licence?.shopName ?? getConfig(s).shop.name;

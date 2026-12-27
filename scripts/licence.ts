/**
 * Licence tool, for the seller only.
 *   npm run licence -- keygen --out D:\ArogyaKeys
 *   npm run licence -- issue --key D:\ArogyaKeys\arogya-private.pem --shop "Shop name" --computer XXXX-XXXX-XXXX-XXXX [--expires 2027-12-31]
 * Every licence is added to issued-licences.csv beside the private key, so a move to another computer can be checked.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { kathmanduDate, isDate } from "@shared/dates.ts";
import { toCsv } from "@shared/csv.ts";

const stop = (text: string): never => { console.error("Stopped: " + text); process.exit(1); };
const { positionals, values: v } = parseArgs({ allowPositionals: true, options: { out: { type: "string" }, key: { type: "string" }, shop: { type: "string" }, computer: { type: "string" }, expires: { type: "string" } } });
const project = process.cwd(), publicFile = join(project, "config/licence-public-key.pem");
const outside = (path: string) => { const r = relative(project, resolve(path)); if (!r.startsWith("..") && !isAbsolute(r)) stop("the private key must be kept outside the project folder."); return resolve(path); };

if (positionals[0] === "keygen") {
  if (!v.out) stop("add --out <folder>.");
  const dir = outside(v.out!), file = join(dir, "arogya-private.pem");
  if (existsSync(file)) stop(`${file} already exists. A new key would make every licence you have issued invalid.`);
  if (existsSync(publicFile)) stop("config/licence-public-key.pem already exists. Replacing it would make every licence you have issued invalid.");
  const pair = generateKeyPairSync("ed25519");
  mkdirSync(dir, { recursive: true }); mkdirSync(dirname(publicFile), { recursive: true });
  writeFileSync(file, pair.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(publicFile, pair.publicKey.export({ type: "spki", format: "pem" }));
  console.log(`Private key: ${file}\nKeep it secret and make a second copy. If it is lost, you cannot issue licences for existing installers.\nPublic key: ${publicFile} (safe to commit)`);
} else if (positionals[0] === "issue") {
  if (!v.key || !v.shop?.trim() || !v.computer) stop('needs --key, --shop and --computer.');
  const computerId = v.computer!.trim().toUpperCase();
  if (!/^([0-9A-F]{4}-){3}[0-9A-F]{4}$/.test(computerId)) stop("the computer ID should look like 1A2B-3C4D-5E6F-7890.");
  if (v.expires && !isDate(v.expires)) stop("write --expires as YYYY-MM-DD.");
  const file = outside(v.key!), key = createPrivateKey(readFileSync(file));
  if (existsSync(publicFile) && createPublicKey(key).export({ type: "spki", format: "pem" }) !== readFileSync(publicFile, "utf8")) stop("this private key does not match config/licence-public-key.pem.");
  const licence = { licenceId: randomBytes(4).toString("hex").toUpperCase(), shopName: v.shop!.trim(), computerId, issuedOn: kathmanduDate(), expiresOn: v.expires ?? null };
  const data = JSON.stringify(licence), signature = sign(null, Buffer.from(data), key).toString("base64");
  const out = join(dirname(file), `${licence.shopName.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")}-${licence.licenceId}.arogya-licence`), log = join(dirname(file), "issued-licences.csv");
  writeFileSync(out, JSON.stringify({ data, signature }, null, 1));
  const rows = [Object.values(licence).map((x) => x ?? "")];
  appendFileSync(log, existsSync(log) ? toCsv(rows).slice(1) : toCsv([Object.keys(licence), ...rows]));
  console.log(`Licence saved: ${out}`);
} else stop("use keygen or issue.");

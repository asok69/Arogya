import { existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp, safeError } from "./app.ts";
import { dailyBackup } from "./services/backup.ts";
import { Store } from "./store.ts";

/** Filled in when an installer is built. A development copy reads config/licence-public-key.pem if it exists. */
declare const __LICENCE_KEY__: string | undefined;
declare const __VERSION__: string | undefined;
const here = dirname(fileURLToPath(import.meta.url));
const root = existsSync(join(here, "migrations")) ? here : resolve(here, "../..");
const migrations = existsSync(join(here, "migrations")) ? join(here, "migrations") : join(root, "server/migrations");
const clientDir = [join(here, "client"), join(root, "dist/client")].find(existsSync);
const keyFile = resolve(here, here.endsWith("dist") ? ".." : "../..", "config/licence-public-key.pem");
const licenceKey = typeof __LICENCE_KEY__ === "string" ? __LICENCE_KEY__ : existsSync(keyFile) ? readFileSync(keyFile, "utf8") : null;

const defaultDir = process.platform === "win32" ? join(process.env.ProgramData ?? "C:\\ProgramData", "Arogya") : join(homedir(), ".arogya");
const dataDir = resolve(process.env.AROGYA_DATA_DIR || defaultDir);
const project = here.endsWith("dist") ? dirname(here) : root;
const inside = relative(project, dataDir);
if (existsSync(join(project, "package.json")) && !inside.startsWith("..") && !isAbsolute(inside)) {
  console.error(`Stopped: the data folder ${dataDir} is inside the project. Choose a folder outside it with AROGYA_DATA_DIR.`);
  process.exit(1);
}

mkdirSync(join(dataDir, "logs"), { recursive: true });
const logFile = join(dataDir, "logs", "errors.log");
if (existsSync(logFile) && statSync(logFile).size > 5_000_000) renameSync(logFile, logFile + ".old");

const store = new Store(dataDir, migrations, undefined, typeof __VERSION__ === "string" ? __VERSION__ : "dev");
const port = Number(process.env.AROGYA_PORT || 4780);
const app = await buildApp({ store, licenceKey, ...(clientDir ? { clientDir } : {}), logger: { level: "warn", file: logFile } });
await app.listen({ host: "127.0.0.1", port });
console.log(`Arogya is running. Open http://localhost:${port}\nData folder: ${dataDir}`);

const backup = () => { try { dailyBackup(store); } catch (e) { app.log.error({ error: safeError(e) }, "daily backup failed"); } };
backup();
const timer = setInterval(backup, 15 * 60_000);
const stop = async () => { clearInterval(timer); await app.close(); store.close(); process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);

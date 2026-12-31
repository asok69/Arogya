// Collects everything the installer needs in installer/app, including Node itself. Run it on Windows for a Windows installer.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
const out = "installer/app", run = (file, ...args) => execFileSync(process.execPath, [file, ...args], { stdio: "inherit" });
run("node_modules/vite/bin/vite.js", "build");
run("scripts/build-server.mjs", "--installer");
rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, "node_modules"), { recursive: true });
for (const f of ["server.mjs", "client", "migrations", "fonts", "data.trie"]) cpSync(join("dist", f), join(out, f), { recursive: true });
cpSync(process.execPath, join(out, basename(process.execPath)));
const { createRequire } = await import("node:module"), require = createRequire(import.meta.url);
const copy = (name) => {
  const from = join("node_modules", name), to = join(out, "node_modules", name); if (existsSync(to)) return;
  cpSync(from, to, { recursive: true, filter: (p) => !/[\\/](deps|src|docs|test|obj|obj\.target|\.deps)([\\/]|$)/.test(p.slice(from.length)) });
  Object.keys(require(`../${from.replaceAll("\\", "/")}/package.json`).dependencies ?? {}).filter((d) => d !== "prebuild-install").forEach(copy);
};
copy("better-sqlite3");
for (const p of readdirSync(join(out, "node_modules/better-sqlite3/prebuilds"))) if (!p.includes(`${process.platform}-${process.arch}`)) rmSync(join(out, "node_modules/better-sqlite3/prebuilds", p), { recursive: true });
// Prove that the collected copy opens a database.
execFileSync(resolve(out, basename(process.execPath)), ["--input-type=module", "-e", 'import D from "better-sqlite3"; new D(":memory:").prepare("select 1").get(); console.log("Packaged database driver works.")'], { stdio: "inherit", cwd: out });

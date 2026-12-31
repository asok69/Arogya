// Bundles the server into dist/server.mjs. With --installer the licence key is built in, so it cannot be removed.
import { build } from "esbuild";
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
const installer = process.argv.includes("--installer"), keyFile = "config/licence-public-key.pem";
if (installer && !existsSync(keyFile)) {
  console.error("Stopped: config/licence-public-key.pem is missing. Run: npm run licence -- keygen --out <a private folder outside this project>");
  process.exit(1);
}
await build({
  entryPoints: ["server/src/index.ts"], outfile: "dist/server.mjs", bundle: true, platform: "node", format: "esm", target: "node22", external: ["better-sqlite3"], tsconfig: "tsconfig.json", legalComments: "none", logLevel: "warning",
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  define: { __VERSION__: JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version), ...(installer ? { __LICENCE_KEY__: JSON.stringify(readFileSync(keyFile, "utf8")) } : {}) },
});
rmSync("dist/migrations", { recursive: true, force: true });
cpSync("server/migrations", "dist/migrations", { recursive: true });
rmSync("dist/fonts", { recursive: true, force: true });
cpSync("server/fonts", "dist/fonts", { recursive: true });
cpSync("node_modules/unicode-properties/data.trie", "dist/data.trie"); // read by the PDF part, from beside server.mjs

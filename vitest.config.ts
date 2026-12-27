import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@shared": fileURLToPath(new URL("./shared/src", import.meta.url)) } },
  test: { include: ["server/test/**/*.test.ts", "shared/test/**/*.test.ts"], testTimeout: 30_000 },
});

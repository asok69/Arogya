import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Each run gets its own empty database in the temporary folder.
process.env.AROGYA_E2E_DIR ??= mkdtempSync(join(tmpdir(), "arogya-e2e-"));
export default defineConfig({
  testDir: "e2e", workers: 1, timeout: 60_000, reporter: "list",
  use: { actionTimeout: 8_000, baseURL: "http://localhost:4781", viewport: { width: 1366, height: 768 }, screenshot: "only-on-failure", timezoneId: "Asia/Kathmandu", ...(process.env.PW_CHROME ? { launchOptions: { executablePath: process.env.PW_CHROME } } : {}) },
  webServer: { command: "node dist/server.mjs", url: "http://localhost:4781/api/me", reuseExistingServer: false, env: { AROGYA_PORT: "4781", AROGYA_DATA_DIR: process.env.AROGYA_E2E_DIR } },
});

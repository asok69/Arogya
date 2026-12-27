import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  root: path("client"), plugins: [react(), tailwind()], resolve: { alias: { "@shared": path("shared/src") } },
  build: { outDir: path("dist/client"), emptyOutDir: true, assetsInlineLimit: 0 },
  server: { port: 5180, strictPort: true, host: "127.0.0.1", proxy: { "/api": { target: "http://127.0.0.1:4780", changeOrigin: false } } },
});

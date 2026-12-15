import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { APP_VERSION_PATTERN } from "./src/lib/version.js";

const rootVersionUrl = new URL("../VERSION", import.meta.url);
const appVersion = existsSync(rootVersionUrl)
  ? readFileSync(rootVersionUrl, "utf8").trim()
  : String(process.env.VITE_APP_VERSION || "").trim();

if (!APP_VERSION_PATTERN.test(appVersion)) {
  throw new Error("VITE_APP_VERSION ou VERSION racine doit fournir une version AAMMJJ.NNN valide.");
}

// Comme en production, empêcher les bibliothèques de contacter des services tiers.
const localHeaders = { "Content-Security-Policy": "connect-src 'self'" };

const versionOfflineCache = {
  // Les fichiers de public sont copiés sans transformation par Vite.
  name: "version-competences-cache",
  writeBundle({ dir }) {
    const worker = resolve(dir, "competences-sw.js");
    const source = readFileSync(worker, "utf8");
    if (!source.includes("__APP_VERSION__")) throw new Error("Version du cache hors ligne introuvable");
    writeFileSync(worker, source.replace("__APP_VERSION__", appVersion));
  },
};

export default defineConfig({
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(appVersion),
  },
  plugins: [react()],
  build: {
    rollupOptions: { plugins: [versionOfflineCache] },
  },
  preview: {
    headers: localHeaders,
    // CI uses an isolated backend behind the same-origin API, like production.
    ...(process.env.CLIMBCREW_TEST_API_TARGET === "http://127.0.0.1:3100" ? {
      proxy: {
        "/api": { target: "http://127.0.0.1:3100", changeOrigin: true },
      },
    } : {}),
  },
  server: {
    headers: localHeaders,
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://backend-dev:3000",
        changeOrigin: true,
      },
    },
  },
});

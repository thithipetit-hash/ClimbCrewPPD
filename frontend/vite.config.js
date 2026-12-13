import { existsSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const rootVersionUrl = new URL("../VERSION", import.meta.url);
const appVersion = String(process.env.VITE_APP_VERSION || "").trim()
  || (existsSync(rootVersionUrl) ? readFileSync(rootVersionUrl, "utf8").trim() : "");

if (!/^\d{6}\.\d{3}$/.test(appVersion)) {
  throw new Error("VITE_APP_VERSION ou VERSION racine doit fournir une version AAMMJJ.NNN valide.");
}

// Comme en production, empêcher les bibliothèques de contacter des services tiers.
const localHeaders = { "Content-Security-Policy": "connect-src 'self'" };

export default defineConfig({
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(appVersion),
  },
  plugins: [react()],
  preview: { headers: localHeaders },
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

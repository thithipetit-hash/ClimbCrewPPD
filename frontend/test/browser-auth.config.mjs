import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "browser-auth.spec.mjs",
  timeout: 90000,
  retries: 0,
  workers: 1,
  reporter: [["line"], ["html", { open: "never" }]],
  use: { browserName: "chromium", viewport: { width: 412, height: 915 }, locale: "fr-FR" },
  webServer: {
    command: "npm run preview -- --port 4173 --strictPort",
    cwd: new URL("..", import.meta.url).pathname,
    url: "http://127.0.0.1:4173",
    timeout: 60000,
  },
});

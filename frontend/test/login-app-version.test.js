import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [appSource, authPageSource] = await Promise.all([
  readFile(new URL("../src/App.jsx", import.meta.url), "utf8"),
  readFile(new URL("../src/components/AuthPage.jsx", import.meta.url), "utf8"),
]);

test("la version applicative transmise par App est visible sur la connexion et son chargement", () => {
  assert.match(appSource, /<AuthPage loading appVersion=\{APP_VERSION\} \/>/);
  assert.equal(appSource.match(/appVersion=\{APP_VERSION\}/g)?.length, 2);
  assert.match(authPageSource, /function LoginAppVersion\(\{ appVersion \}\)/);
  assert.match(authPageSource, /loading = false,\s+appVersion,/);
  assert.match(authPageSource, /data-testid="login-app-version">Version : \{appVersion\}/);
  assert.equal(authPageSource.match(/<LoginAppVersion appVersion=\{appVersion\} \/>/g)?.length, 2);
});

test("the login version is not hidden by the historical CSS rule", async () => {
  const css = await readFile(new URL("../src/styles/index.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /\.auth-card\s*>\s*\.small:last-child\s*\{[^}]*display\s*:\s*none/);
});

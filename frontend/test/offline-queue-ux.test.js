import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [hookSource, appSource] = await Promise.all([
  readFile(new URL("../src/hooks/useOfflineRealisations.js", import.meta.url), "utf8"),
  readFile(new URL("../src/App.jsx", import.meta.url), "utf8"),
]);

test("la synchronisation hors ligne expose un échec visible et désactive l'action impossible", () => {
  assert.match(hookSource, /if \(!navigator\.onLine\) \{\s*markOffline\(\);\s*return;/);
  assert.match(hookSource, /setError\(OFFLINE_SYNC_MESSAGE\)/);
  assert.match(hookSource, /addEventListener\("offline", markOffline\)/);
  assert.match(
    appSource,
    /disabled=\{offlineRealisations\.syncing \|\| !offlineRealisations\.online\}/,
  );
});

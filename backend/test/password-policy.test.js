import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("la politique de mot de passe utilise un minimum de 8 caractères partout", async () => {
  const [frontend, recovery, frontendPolicy, runtimeSecurity, security, requestAccess] = await Promise.all([
    readFile(new URL("../../frontend/src/App.jsx", import.meta.url), "utf8"),
    readFile(new URL("../../frontend/src/lib/auth-recovery-actions.js", import.meta.url), "utf8"),
    readFile(new URL("../../frontend/src/lib/password-policy.js", import.meta.url), "utf8"),
    readFile(new URL("../security/runtime-helpers.js", import.meta.url), "utf8"),
    readFile(new URL("../admin-users/security.js", import.meta.url), "utf8"),
    readFile(new URL("../admin-users/email-association-service.js", import.meta.url), "utf8"),
  ]);

  assert.match(frontend, /createAuthRecoveryActions\(/);
  assert.match(recovery, /from "\.\/password-policy\.js"/);
  assert.match(recovery, /PASSWORD_RULE_TEXT/);
  assert.match(recovery, /isStrongPassword/);
  assert.match(frontendPolicy, /8 caractères minimum/);
  assert.match(frontendPolicy, /value\.length >= 8/);

  assert.match(runtimeSecurity, /Buffer\.byteLength\(value, "utf8"\) <= 72/);
  assert.match(runtimeSecurity, /value\.length >= 8/);
  assert.match(security, /from "\.\.\/security\/runtime-helpers\.js"/);
  assert.match(security, /isStrongPassword/);
  assert.doesNotMatch(security, /function isStrongPassword/);
  assert.match(requestAccess, /entre 8 caractères et 72 octets/);
  assert.match(requestAccess, /isStrongPassword\(password\)/);

  assert.doesNotMatch(frontendPolicy, /value\.length >= 12/);
  assert.doesNotMatch(runtimeSecurity, /value\.length >= 12/);
  assert.doesNotMatch(security, /value\.length >= 12/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { serializeUser } from "../admin-users/user-serializer.js";
import { emailMatchKey } from "../admin-users/security.js";
import { getAccessLogRetentionDays, purgeExpiredAccessLogs } from "../admin-users/access-log-retention.js";

test("la sérialisation des comptes ne divulgue pas les secrets", () => {
  const result = serializeUser({ id: 12, participant_id: 23, role: "admin", password_hash: "fake-hash", token_hash: "fake-token", status: "active" });
  assert.equal(result.id, "12");
  assert.equal(result.participantId, "23");
  assert.equal(result.isAdmin, true);
  assert.equal(result.theme_preference, "auto");
  assert.equal(result.status, "active");
  assert.equal(Object.hasOwn(result, "password_hash"), false);
  assert.equal(Object.hasOwn(result, "token_hash"), false);
});
test("un membre non associé conserve son rôle et sa préférence", () => {
  const result = serializeUser({ id: 12, role: "user", participant_id: null, theme_preference: "dark" });
  assert.equal(result.participantId, null);
  assert.equal(result.isAdmin, false);
  assert.equal(result.theme_preference, "dark");
});
for (const [email, expected] of [
  [" A.B+alias@GMAIL.COM ", "ab@gmail.com"],
  ["a.b@googlemail.com", "ab@gmail.com"],
  ["a.b+alias@example.invalid", "a.b+alias@example.invalid"],
  ["invalid", "invalid"],
]) {
  test("normalisation identité : " + email, () => assert.equal(emailMatchKey(email), expected));
}
for (const [input, expected] of [["7",7],["730",730],["6",90],["731",90],["7.5",90],["abc",90],["",90]]) {
  test("rétention des journaux : " + input, () => assert.equal(getAccessLogRetentionDays(input), expected));
}
test("purge des journaux : durée paramétrée, pas de suppression hors seuil", async () => {
  const pool = { query: async (sql, params) => {
    assert.match(sql, /where created_at < now\(\)/);
    assert.deepEqual(params, [90]);
    return { rowCount: 3 };
  }};
  assert.deepEqual(await purgeExpiredAccessLogs({ pool, retentionDays: 90 }), { retentionDays: 90, deleted: 3 });
});
test("purge vide : résultat explicite", async () => {
  assert.deepEqual(await purgeExpiredAccessLogs({ pool: { query: async () => ({}) }, retentionDays: 30 }), { retentionDays: 30, deleted: 0 });
});
test("une erreur de purge remonte au planificateur", async () => {
  await assert.rejects(purgeExpiredAccessLogs({ pool: { query: async () => { throw Error("database unavailable"); } }, retentionDays: 90 }), /database unavailable/);
});

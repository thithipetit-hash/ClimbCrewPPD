import test from "node:test";
import assert from "node:assert/strict";
import { purgeExpiredSecurityData } from "../admin-users/security-retention-service.js";

test("la purge cible uniquement les jetons et sessions dans une transaction", async (t) => {
  const deletedRows = new Map([
    ["email_verification_tokens", 2],
    ["email_change_tokens", 1],
    ["password_reset_tokens", 0],
    ["user_sessions", 3],
  ]);
  const query = t.mock.fn(async (sql) => {
    const table = /^delete from (\w+)/.exec(sql.trim())?.[1];
    return { rows: [], rowCount: deletedRows.get(table) ?? 0 };
  });
  const release = t.mock.fn();
  const pool = { connect: async () => ({ query, release }) };
  const config = { tokenDays: 7, sessionDays: 30 };

  const result = await purgeExpiredSecurityData({ pool, config });

  const statements = query.mock.calls.map(({ arguments: [sql, parameters] }) => [
    sql.trim().split("\n")[0],
    parameters,
  ]);
  assert.deepEqual(statements, [
    ["begin", undefined],
    ["delete from email_verification_tokens", [7]],
    ["delete from email_change_tokens", [7]],
    ["delete from password_reset_tokens", [7]],
    ["delete from user_sessions", [30]],
    ["commit", undefined],
  ]);
  assert.deepEqual(result, {
    ...config,
    deletedEmailVerificationTokens: 2,
    deletedEmailChangeTokens: 1,
    deletedPasswordResetTokens: 0,
    deletedSessions: 3,
  });
  assert.equal(release.mock.callCount(), 1);
});

test("un échec de purge annule la transaction et libère la connexion", async (t) => {
  const failure = new Error("Échec de suppression des jetons");
  const query = t.mock.fn(async (sql) => {
    if (sql.trim().startsWith("delete from email_change_tokens")) throw failure;
    return { rowCount: 1 };
  });
  const release = t.mock.fn();
  const pool = { connect: async () => ({ query, release }) };

  await assert.rejects(purgeExpiredSecurityData({ pool, config: { tokenDays: 7, sessionDays: 30 } }), failure);

  assert.deepEqual(
    query.mock.calls.map(({ arguments: [sql] }) => sql.trim().split("\n")[0]),
    ["begin", "delete from email_verification_tokens", "delete from email_change_tokens", "rollback"],
  );
  assert.equal(release.mock.callCount(), 1);
});

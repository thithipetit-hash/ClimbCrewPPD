import test from "node:test";
import assert from "node:assert/strict";
import { withTransaction } from "../admin-users/database.js";

function createPool() {
  const statements = [];
  const client = {
    async query(statement) {
      statements.push(statement);
      return { rowCount: 0, rows: [] };
    },
    release() {
      statements.push("release");
    },
  };
  return {
    statements,
    async connect() {
      return client;
    },
  };
}

test("withTransaction commit et libère le client après succès", async () => {
  const pool = createPool();
  const result = await withTransaction(pool, async (client) => {
    await client.query("update test set value = 1");
    return "ok";
  });

  assert.equal(result, "ok");
  assert.deepEqual(pool.statements, [
    "begin",
    "update test set value = 1",
    "commit",
    "release",
  ]);
});

test("withTransaction rollback et libère le client après erreur", async () => {
  const pool = createPool();
  await assert.rejects(
    () => withTransaction(pool, async () => {
      throw new Error("échec métier");
    }),
    /échec métier/,
  );

  assert.deepEqual(pool.statements, [
    "begin",
    "rollback",
    "release",
  ]);
});

test("withTransaction prend en compte le niveau d'isolation demandé", async () => {
  const pool = createPool();
  await withTransaction(pool, async () => "ok", {
    isolationLevel: "serializable",
  });

  assert.deepEqual(pool.statements, [
    "begin isolation level serializable",
    "commit",
    "release",
  ]);
});

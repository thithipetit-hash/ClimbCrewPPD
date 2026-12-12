import test from "node:test";
import assert from "node:assert/strict";
import { installSessionReadRoutes } from "../session-read-routes.js";

function fixture({ exists = true, count = 0, fail = false } = {}) {
  const handlers = new Map();
  const calls = [];
  let released = false;
  const session = { id: "s1", date: "2026-12-12", slot: "midi", status: "libre", referent_id: 7 };
  const client = {
    async query(sql, params) {
      const normalized = sql.trim().replace(/\s+/g, " ");
      calls.push({sql: normalized, params});
      if (normalized.includes("for update")) return {rowCount: Number(exists), rows: exists ? [session] : []};
      if (normalized.includes("select participant_id")) return {rows: [{participant_id: 3}, {participant_id: 2}]};
      if (normalized.includes("count(*)")) return {rows: [{count}]};
      if (fail && normalized.startsWith("delete from sessions")) throw Error("database failure");
      return {rowCount: 1, rows: []};
    },
    release() { released = true; },
  };
  const pool = {
    connect: async () => client,
    async query(sql, params) {
      calls.push({sql, params});
      return {rows: sql.includes("join sessions") ? [
        {session_id: "s1", participant_id: 3},
        {session_id: "s1", participant_id: 2},
        {session_id: "s1", participant_id: 3},
      ] : [session]};
    },
  };
  const requireAuth = () => {};
  const requireAdmin = () => {};
  const app = {
    get: (path, ...args) => handlers.set("GET " + path, args),
    delete: (path, ...args) => handlers.set("DELETE " + path, args),
  };
  installSessionReadRoutes(app, {pool, requireAuth, requireAdmin});
  const response = {code: 200, body: undefined, status(code) {this.code = code; return this;}, json(body) {this.body = body; return this;}, send() {return this;}};
  return {handlers, calls, response, requireAuth, requireAdmin, released: () => released};
}
test("la lecture du planning conserve l'ordre des inscrits et déduplique", async () => {
  const f = fixture();
  const [auth, handler] = f.handlers.get("GET /sessions");
  assert.equal(auth, f.requireAuth);
  await handler({query: {from: "2026-12-01", to: "2026-12-31"}}, f.response);
  assert.equal(f.response.code, 200);
  assert.deepEqual(f.response.body[0].participantIds, ["3","2"]);
  assert.equal(f.response.body[0].referentId, "7");
  assert.ok(f.calls.every(c => c.params.join(",") === "2026-12-01,2026-12-31"));
});
for (const query of [{from:"2026-02-30"}, {from:"12/12/2026"}, {from:"2026-12-31",to:"2026-12-01"}]) {
  test("fenêtre de planning invalide : " + JSON.stringify(query), async () => {
    const f = fixture();
    await f.handlers.get("GET /sessions").at(-1)({query}, f.response);
    assert.equal(f.response.code, 400);
    assert.equal(f.calls.length, 0);
  });
}
for (const [options, expected, transaction] of [
  [{exists:false},404,"rollback"], [{count:2},409,"rollback"],
  [{},204,"commit"], [{fail:true},500,"rollback"],
]) {
  test("suppression de séance : HTTP " + expected, async () => {
    const f = fixture(options);
    const [auth, admin, handler] = f.handlers.get("DELETE /sessions/:id");
    assert.equal(auth, f.requireAuth);
    assert.equal(admin, f.requireAdmin);
    await handler({params:{id:"s1"}, auth:{user:{id:"42"}}, headers:{}}, f.response);
    assert.equal(f.response.code, expected);
    assert.equal(f.calls.at(-1).sql, transaction);
    assert.equal(f.released(), true);
    if (expected === 409) {
      assert.equal(f.response.body.retainedRealisations, 2);
      assert.ok(!f.calls.some(c => c.sql.startsWith("delete")));
    }
    if (expected === 204) {
      const log = f.calls.find(c => c.sql.startsWith("insert into access_logs"));
      assert.deepEqual(JSON.parse(log.params[3]).before.participantIds, ["3","2"]);
    }
  });
}

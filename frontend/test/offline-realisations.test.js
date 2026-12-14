import { apiFetch } from "../src/lib/api.js";
import test from "node:test";
import assert from "node:assert/strict";
import { pendingRealisations, saveOfflineCapableRealisation, synchronizePendingRealisations } from "../src/lib/offline-realisations.js";
function storage() {
  const values = new Map();
  return { get length() { return values.size; }, key: (i) => [...values.keys()][i], getItem: (k) => values.get(k), setItem: (k,v) => values.set(k,v), removeItem: (k) => values.delete(k) };
}
test("offline creation persists and is isolated by account; replay preserves date and ID", async () => {
  const local = storage();
  const realisation = { dateRealisation: "2026-12-14T12:00:00", participantId: "p1" };
  const result = await saveOfflineCapableRealisation({ storage: local, accountId: "a", realisation, online: false, uuid: () => "test" });
  assert.equal(result.pending, true);
  assert.equal(pendingRealisations(local, "b").length, 0);
  const [pending] = pendingRealisations(local, "a");
  assert.equal(pending.dateRealisation, realisation.dateRealisation);
  await assert.rejects(synchronizePendingRealisations({ storage: local, accountId: "a", request: async () => { throw Error("offline"); }, isActive: () => true }), /offline/);
  assert.equal(pendingRealisations(local, "a").length, 1);
  await synchronizePendingRealisations({ storage: local, accountId: "a", request: async (_, options) => JSON.parse(options.body), isActive: () => true, onSaved: (saved) => assert.equal(saved.id, pending.id) });
  assert.equal(pendingRealisations(local, "a").length, 0);
});
test("network failure queues, HTTP validation failure does not", async () => {
  const local = storage();
  const args = { storage: local, accountId: "a", realisation: {}, online: true, uuid: () => "test" };
  await assert.rejects(saveOfflineCapableRealisation({ ...args, request: async () => { throw Object.assign(Error("invalid"), { status: 400 }); } }), /invalid/);
  assert.equal(local.length, 0);
  await saveOfflineCapableRealisation({ ...args, request: async () => { throw Object.assign(Error("network"), { isNetworkError: true }); } });
  assert.equal(local.length, 1);
});

for (const status of [400, 422, 401, 403, 429, 503]) {
  test(`replay after HTTP ${status} retains rejected items and continues only for validation errors`, async (t) => {
    const local = storage();
    const args = { storage: local, accountId: "a" };
    for (const id of ["first", "second"]) {
      await saveOfflineCapableRealisation({ ...args, realisation: {}, online: false, uuid: () => id });
    }
    const [first, second] = pendingRealisations(local, "a");
    const sent = [];
    const saved = [];
    globalThis.document = { cookie: "" };
    t.after(() => { delete globalThis.document; });
    t.mock.method(globalThis, "fetch", async (_, options) => {
      const payload = JSON.parse(options.body);
      sent.push(payload.id);
      return payload.id === first.id ? Response.json({ error: "Refus" }, { status }) : Response.json(payload);
    });
    await assert.rejects(synchronizePendingRealisations({
      ...args, request: apiFetch, isActive: () => true, onSaved: (item) => saved.push(item),
    }), { status });
    const canContinue = status === 400 || status === 422;
    assert.deepEqual(sent, canContinue ? [first.id, second.id] : [first.id]);
    assert.deepEqual(saved, canContinue ? [second] : []);
    assert.deepEqual(pendingRealisations(local, "a"), canContinue ? [first] : [first, second]);
  });
}

test("persists before transmission and clears only after acknowledgement", async () => {
  const local = storage();
  const result = await saveOfflineCapableRealisation({
    storage: local, accountId: "a", realisation: {}, online: true, uuid: () => "test",
    request: async (_, options) => {
      const payload = JSON.parse(options.body);
      assert.deepEqual(pendingRealisations(local, "a"), [payload]);
      return payload;
    },
  });
  assert.equal(result.saved.id, "realisation-offline-test");
  assert.equal(local.length, 0);
});
test("ambiguous server failure preserves the same identifier for retry", async () => {
  const local = storage();
  const result = await saveOfflineCapableRealisation({
    storage: local, accountId: "a", realisation: {}, online: true, uuid: () => "test",
    request: async () => { throw Object.assign(Error("unavailable"), { status: 503 }); },
  });
  assert.equal(result.pending, true);
  assert.equal(pendingRealisations(local, "a")[0].id, "realisation-offline-test");
});

test("a corrupted queue entry does not block replay of valid realisations", async () => {
  const local = storage();
  local.setItem("climbcrew:offline-realisation:a:corrupted", "{truncated");
  await saveOfflineCapableRealisation({
    storage: local, accountId: "a", realisation: {}, online: false, uuid: () => "valid",
  });
  const saved = [];

  await assert.rejects(synchronizePendingRealisations({
    storage: local,
    accountId: "a",
    request: async (_, options) => JSON.parse(options.body),
    isActive: () => true,
    onSaved: (realisation) => saved.push(realisation),
  }), /illisibles/);

  assert.deepEqual(saved.map((realisation) => realisation.id), ["realisation-offline-valid"]);
  assert.equal(local.length, 1);
  assert.equal(local.getItem("climbcrew:offline-realisation:a:corrupted"), "{truncated");
});

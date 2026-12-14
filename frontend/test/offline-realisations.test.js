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
  await assert.rejects(saveOfflineCapableRealisation({ ...args, request: async () => { throw Error("invalid"); } }), /invalid/);
  assert.equal(local.length, 0);
  await saveOfflineCapableRealisation({ ...args, request: async () => { throw Object.assign(Error("network"), { isNetworkError: true }); } });
  assert.equal(local.length, 1);
});

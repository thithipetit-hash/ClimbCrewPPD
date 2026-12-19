import test from "node:test";
import assert from "node:assert/strict";
import { httpError, sendHttpError } from "../http-error.js";
import { setPrivateCache, setAuthenticatedCache } from "../cache-policy.js";

function createResponse() {
  const result = { status: 200, body: null, headers: {} };
  return {
    result,
    status(value) {
      result.status = value;
      return this;
    },
    json(value) {
      result.body = value;
      return result;
    },
    set(name, value) {
      result.headers[name] = value;
      return this;
    },
  };
}

test("sendHttpError conserve les erreurs métier sans masquer les détails client", () => {
  const res = createResponse();
  sendHttpError(res, httpError(409, "Modification concurrente"));
  assert.equal(res.result.status, 409);
  assert.deepEqual(res.result.body, { error: "Modification concurrente" });
});

test("sendHttpError masque les erreurs serveur", () => {
  const res = createResponse();
  sendHttpError(res, new Error("détail PostgreSQL"), "Opération impossible");
  assert.equal(res.result.status, 500);
  assert.deepEqual(res.result.body, { error: "Opération impossible" });
});

test("les politiques de cache privées sont explicites", () => {
  const noStore = createResponse();
  setPrivateCache(noStore);
  assert.equal(noStore.result.headers["Cache-Control"], "private, no-store");

  const cached = createResponse();
  setAuthenticatedCache(cached, 300);
  assert.equal(cached.result.headers["Cache-Control"], "private, max-age=300, must-revalidate");
});

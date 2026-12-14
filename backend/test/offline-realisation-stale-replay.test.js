import assert from "node:assert/strict";
import test from "node:test";

import { installRealisationManagementRoutes } from "../realisation-management-routes.js";

test("un rejeu hors ligne déjà persisté acquitte une charge locale devenue incomplète", async () => {
  let postRealisation;
  const app = {
    post(path, ...handlers) {
      if (path === "/realisations") postRealisation = handlers.at(-1);
    },
    put() {},
    delete() {},
  };
  const persisted = {
    id: "realisation-offline-12345678-1234-1234-1234-123456789abc",
    participantId: "7",
    sessionId: "session-1",
    voieId: "voie-1",
    dateRealisation: "2026-12-13",
    styleRealisation: "travaillee",
    commentaire: "Valeur enregistrée",
    cotationProposee: "6a",
    nbEssais: "2",
    modeRealisation: "en_tete",
    rating: 4,
    chute: false,
    assureurId: null,
    videoUrls: [],
  };
  const client = {
    async query(sql) {
      const normalized = String(sql).replace(/\s+/g, " ").trim().toLowerCase();
      if (["begin isolation level serializable", "rollback"].includes(normalized)) {
        return { rowCount: 0, rows: [] };
      }
      if (normalized.includes("from realisations") && normalized.includes("where id = $1")) {
        return { rowCount: 1, rows: [persisted] };
      }
      throw new Error(`Requête inattendue : ${normalized}`);
    },
    release() {},
  };
  installRealisationManagementRoutes(app, {
    requireAuth: () => {},
    pool: { async connect() { return client; } },
  });

  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
  await postRealisation({
    auth: { user: { id: "account-1", role: "member", participantId: "7" } },
    body: {
      id: persisted.id,
      participantId: "7",
      offlineAccountId: "account-1",
    },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, persisted);
});

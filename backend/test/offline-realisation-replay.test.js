import assert from "node:assert/strict";
import test from "node:test";

import { installRealisationManagementRoutes } from "../realisation-management-routes.js";

test("un rejeu hors ligne acquitté renvoie la réalisation persistée canonique", async () => {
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
    sessionId: "session-canonique",
    voieId: "voie-canonique",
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
  const queries = [];
  const client = {
    async query(sql) {
      const normalized = String(sql).replace(/\s+/g, " ").trim().toLowerCase();
      queries.push(normalized);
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
  const pool = { async connect() { return client; } };
  installRealisationManagementRoutes(app, { requireAuth: () => {}, pool });

  const request = {
    auth: { user: { id: "account-1", role: "member", participantId: "7" } },
    body: {
      ...persisted,
      offlineAccountId: "account-1",
      sessionId: "session-rejouee",
      commentaire: "Valeur locale obsolète",
    },
  };
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };

  await postRealisation(request, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, persisted);
  assert.equal(queries.includes("rollback"), true);
  assert.equal(queries.some((sql) => sql.startsWith("insert into realisations")), false);
});

test("le premier rejeu hors ligne renvoie les valeurs réellement persistées", async () => {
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
    commentaire: "",
    cotationProposee: "",
    nbEssais: "",
    modeRealisation: "en_tete",
    rating: null,
    chute: false,
    assureurId: null,
    videoUrls: [],
  };
  const queries = [];
  const query = async (sql) => {
    const normalized = String(sql).replace(/\s+/g, " ").trim().toLowerCase();
    queries.push(normalized);
    if (["begin isolation level serializable", "commit"].includes(normalized)) {
      return { rowCount: 0, rows: [] };
    }
    if (normalized.includes("from realisations") && normalized.includes("where id = $1")) {
      return { rowCount: 0, rows: [] };
    }
    if (normalized.includes("select id, moulinette_only from routes")) {
      return { rowCount: 1, rows: [{ id: "voie-1", moulinette_only: false }] };
    }
    if (normalized.includes("from sessions s")) {
      return { rowCount: 1, rows: [{ date: "2026-12-13" }] };
    }
    if (normalized.startsWith("insert into realisations")) {
      return { rowCount: 1, rows: [persisted] };
    }
    if (normalized.includes("from participants p cross join routes r")) {
      return { rowCount: 1, rows: [{}] };
    }
    if (normalized.startsWith("insert into chat_messages")) {
      return { rowCount: 1, rows: [] };
    }
    throw new Error(`Requête inattendue : ${normalized}`);
  };
  const client = { query, release() {} };
  const pool = { query, async connect() { return client; } };
  installRealisationManagementRoutes(app, { requireAuth: () => {}, pool });

  const request = {
    auth: { user: { id: "account-1", role: "member", participantId: "7" } },
    body: {
      ...persisted,
      offlineAccountId: "account-1",
      assureurId: "",
    },
  };
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };

  await postRealisation(request, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, persisted);
  assert.equal(response.body.assureurId, null);
  assert.match(
    queries.find((sql) => sql.startsWith("insert into realisations")),
    /returning .*assureur_id as "assureurid"/,
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import { assertRealisationIntegrity, RealisationIntegrityError } from "./realisation-integrity.js";

function makePool({ enrolled = true, date = "2026-11-19", belayerEnrolled = true, moulinetteOnly = false, routeExists = true } = {}) {
  return {
    async query(sql) {
      if (sql.includes("from routes")) return { rowCount: routeExists ? 1 : 0, rows: routeExists ? [{ id: "route-1", moulinette_only: moulinetteOnly }] : [] };
      if (sql.includes("join participants")) {
        return { rowCount: belayerEnrolled ? 1 : 0, rows: belayerEnrolled ? [{}] : [] };
      }
      if (sql.includes("from sessions")) {
        if (!enrolled) return { rowCount: 0, rows: [] };
        return { rowCount: 1, rows: [{ date }] };
      }
      throw Error("Unexpected SQL");
    },
  };
}
const realisation = {
  voieId: "route-1",
  sessionId: "session-1",
  dateRealisation: "2026-11-19T12:00:00",
  chute: false,
  assureurId: "",
};
test("an enrolled member may record without a paid contribution", async () => {
  await assert.doesNotReject(assertRealisationIntegrity({
    pool: makePool(), realisation, participantId: "123",
  }));
});
test("a member without session attendance remains blocked", async () => {
  await assert.rejects(assertRealisationIntegrity({
    pool: makePool({ enrolled: false }), realisation, participantId: "123",
  }), RealisationIntegrityError);
});
test("the date must match the session", async () => {
  await assert.rejects(assertRealisationIntegrity({
    pool: makePool({ date: "2026-11-18" }), realisation, participantId: "123",
  }), /La date de réalisation/);
});
test("a belayer is required when a fall is recorded", async () => {
  await assert.rejects(assertRealisationIntegrity({
    pool: makePool(), realisation: { ...realisation, chute: true }, participantId: "123",
  }), /binôme assureur/);
});

test("an enchainement cannot contain a fall", async () => {
  for (const styleRealisation of ["a_vue", "flash", "travaillee"]) {
    await assert.rejects(assertRealisationIntegrity({
      pool: makePool(), realisation: { ...realisation, chute: true, styleRealisation }, participantId: "123",
    }), /ne peut pas comporter de chute/);
  }
});
test("lead is rejected on top-rope-only routes", async () => {
  await assert.rejects(assertRealisationIntegrity({
    pool: makePool({ moulinetteOnly: true }), realisation: { ...realisation, modeRealisation: "en_tete" }, participantId: "123",
  }), /réservée à la moulinette/);
  await assert.doesNotReject(assertRealisationIntegrity({
    pool: makePool({ moulinetteOnly: true }), realisation: { ...realisation, modeRealisation: "moulinette" }, participantId: "123",
  }));
});

test("a nonexistent route is refused", async () => {
  await assert.rejects(assertRealisationIntegrity({
    pool: makePool({ routeExists: false }), realisation, participantId: "123",
  }), /voie sélectionnée n'existe pas/);
});
test("an unlinked account cannot create a realisation", async () => {
  await assert.rejects(assertRealisationIntegrity({
    pool: makePool(), realisation, participantId: "",
  }), { status: 403 });
});
test("a climber cannot belay themselves", async () => {
  await assert.rejects(assertRealisationIntegrity({
    pool: makePool(), realisation: { ...realisation, assureurId: "123" }, participantId: "123",
  }), /propre assureur/);
});
test("a belayer not enrolled in the session is refused", async () => {
  await assert.rejects(assertRealisationIntegrity({
    pool: makePool({ belayerEnrolled: false }), realisation: { ...realisation, assureurId: "456" }, participantId: "123",
  }), /même séance/);
});
test("a non-enchainement with a fall and valid belayer is accepted", async () => {
  await assert.doesNotReject(assertRealisationIntegrity({
    pool: makePool(), realisation: { ...realisation, chute: true, styleRealisation: "non_enchainee", assureurId: "456" }, participantId: "123",
  }));
});

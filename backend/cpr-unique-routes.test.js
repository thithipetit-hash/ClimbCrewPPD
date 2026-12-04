import test from "node:test";
import assert from "node:assert/strict";
import { calculateCpr } from "../shared/cpr.js";
import { isSuccessfulRealisation } from "../shared/realisation-mode.js";

test("CPR retains the best eligible ascent per route before limiting results", () => {
  const ascent = (id, voieId, modeRealisation, dateRealisation, styleRealisation = "travaillee") =>
    ({ id, voieId, modeRealisation, dateRealisation, styleRealisation });
  const result = calculateCpr({
    realisations: [
      ascent("lead", 1, "en_tete", "2026-11-20"),
      ascent("repeat", 1, "en_tete", "2026-11-19"),
      ascent("toprope", 1, "moulinette", "2026-11-21"),
      ascent("second", 2, "en_tete", "2026-11-22"),
      ascent("old", 3, "en_tete", "2026-01-01"),
      ascent("failed", 3, "en_tete", "2026-11-22", "projet"),
    ],
    routesById: { 1: { cotationReference: "6b" }, 2: { cotationReference: "6a" }, 3: { cotationReference: "6b" } },
    grades: ["5c", "6a", "6b"],
    isSuccessful: isSuccessfulRealisation,
    now: Date.parse("2026-12-04"),
    maxRealisations: 2,
  });
  assert.deepEqual(result.timeline.map(item => item.id), ["lead", "second"]);
  assert.equal(result.averageIndex, 1.5);
});

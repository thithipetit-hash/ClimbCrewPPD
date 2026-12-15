import test from "node:test";
import assert from "node:assert/strict";
import { getRealisationMode, getRealisationWeight, isSuccessfulLeadRealisation, isSuccessfulRealisation, normalizeRealisationCriterion, normalizeRealisationMode } from "../../shared/realisation-mode.js";

test("HAL regression: mode-trim", () => {
  assert.equal(normalizeRealisationMode("  EN_TETE  "), "en_tete");
});

test("HAL regression: criterion-trim", () => {
  assert.equal(normalizeRealisationCriterion("  FLASH  "), "flash");
});

test("HAL regression: mode-invalid", () => {
  assert.equal(normalizeRealisationMode("unknown"), "");
});

test("HAL regression: criterion-null", () => {
  assert.equal(normalizeRealisationCriterion(null), "");
});

test("HAL regression: route-overrides-lead", () => {
  assert.equal(getRealisationMode({"modeRealisation":"en_tete"}, {"moulinette_only":true}), "moulinette");
});

test("HAL regression: legacy-snake-case", () => {
  assert.equal(getRealisationMode({"style_realisation":"moulinette"}), "moulinette");
});

test("HAL regression: lead-route-restriction", () => {
  assert.equal(isSuccessfulLeadRealisation({"modeRealisation":"en_tete","styleRealisation":"flash"}, {"moulinetteOnly":true}), false);
});

test("HAL regression: project-not-success", () => {
  assert.equal(isSuccessfulRealisation({"styleRealisation":"projet"}), false);
});

test("HAL regression: top-rope-weight", () => {
  assert.equal(getRealisationWeight({"modeRealisation":"moulinette","styleRealisation":"flash"}), 0.85);
});

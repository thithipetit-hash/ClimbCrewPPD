import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRealisationCriterion, normalizeRealisationMode } from "../../shared/realisation-mode.js";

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

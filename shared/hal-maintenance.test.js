import assert from "node:assert/strict";
import test from "node:test";
import { formatPassportLabel } from "./passports.js";

test("passport: unknown and inherited keys remain text", () => {
  for (const value of ["constructor", "__proto__", "toString", "inconnu"]) {
    assert.equal(formatPassportLabel(value), value);
  }
  assert.equal(formatPassportLabel("jaune"), "Jaune");
  assert.equal(formatPassportLabel(null), "Gris clair");
});

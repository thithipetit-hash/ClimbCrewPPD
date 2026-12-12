import test from "node:test";
import assert from "node:assert/strict";
import { getRealisationWarnings } from "../../shared/realisation-mode.js";

const candidate = {
  id: "new", participantId: "1", voieId: "v1", sessionId: "s1",
  dateRealisation: "2026-12-12T12:00:00", styleRealisation: "a_vue",
  assureurId: "2",
};
const prior = { ...candidate, id: "old", dateRealisation: "2026-12-11T12:00:00" };

test("première réalisation à vue cohérente : aucun avertissement", () => {
  assert.deepEqual(getRealisationWarnings(candidate, []), []);
});
for (const styleRealisation of ["a_vue", "flash"]) {
  for (const previousStyle of ["a_vue", "flash", "projet", "non_enchainee"]) {
    test(`${styleRealisation} après ${previousStyle} déclenche un avertissement`, () => {
      assert.match(getRealisationWarnings({ ...candidate, styleRealisation }, [{ ...prior, styleRealisation: previousStyle }])[0], /à vue \/ flash/);
    });
  }
}
test("une réalisation travaillée peut être répétée", () => {
  assert.deepEqual(getRealisationWarnings({ ...candidate, styleRealisation: "travaillee" }, [prior]), []);
});
test("une autre voie, un autre membre ou une date future ne déclenchent pas le contrôle historique", () => {
  assert.deepEqual(getRealisationWarnings(candidate, [
    { ...prior, voieId: "v2" },
    { ...prior, participantId: "3" },
    { ...prior, dateRealisation: "2026-12-13T12:00:00" },
  ]), []);
});
test("modifier une réalisation ne la compte pas comme tentative précédente", () => {
  assert.deepEqual(getRealisationWarnings(candidate, [candidate]), []);
});
test("la seizième réalisation de la séance déclenche un avertissement, pas la quinzième", () => {
  const history = Array.from({length: 15}, (_, i) => ({ ...prior, id: String(i), voieId: `v-${i}` }));
  assert.deepEqual(getRealisationWarnings(candidate, history.slice(0,14)), []);
  assert.match(getRealisationWarnings(candidate, history)[0], /15 réalisations/);
});
test("le volume ignore les autres séances et les autres membres", () => {
  const history = Array.from({length: 16}, (_, i) => ({ ...prior, id: String(i), voieId: "v2", ...(i % 2 ? {sessionId: "s2"} : {participantId: "3"}) }));
  assert.deepEqual(getRealisationWarnings(candidate, history), []);
});
test("le binôme absent est signalé sans bloquer", () => {
  assert.deepEqual(getRealisationWarnings({ ...candidate, assureurId: "" }), ["Aucun binôme assureur renseigné."]);
});
test("les avertissements se cumulent", () => {
  const history = Array.from({length: 15}, (_, i) => ({ ...prior, id: String(i) }));
  assert.equal(getRealisationWarnings({ ...candidate, assureurId: "" }, history).length, 3);
});

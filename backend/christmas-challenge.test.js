import test from "node:test";
import assert from "node:assert/strict";
import { christmasProgress, CHRISTMAS_OBJECTIVES, scoreChristmasParticipant } from "./christmas-challenge.js";

const challenge = { startsOn: "2026-12-01", endsOn: "2026-12-31" };
const row = (id, day, extra = {}) => ({ voieId: String(id), dateRealisation: day, styleRealisation: "travaillee", modeRealisation: "en_tete", cotationReference: "6a", color: "rouge", ...extra });

test("all ten objectives total 200 points", () => {
  const values = Object.fromEntries(CHRISTMAS_OBJECTIVES.map(item => [item.id, item.target]));
  assert.equal(christmasProgress(values).score, 200);
  assert.equal(christmasProgress(values).tier, "diamant");
  assert.equal(christmasProgress().score, 0);
});

test("December boundaries, duplicate routes, failed attempts, prior completions and weeks", () => {
  const result = scoreChristmasParticipant([
    row(1,"2026-11-30"), row(1,"2026-12-01"), row(1,"2026-12-08"),
    row(2,"2026-12-15"), row(3,"2026-12-31",{ modeRealisation:"moulinette" }),
    row(4,"2026-12-10",{ styleRealisation:"test" }), row(5,"2027-01-01")
  ], challenge, "5c");
  assert.deepEqual(result.completedRouteIds, ["1","2","3"]);
  assert.equal(result.leadCount,2);
  assert.equal(result.objectives.find(item => item.id === "newRoutes").value,2);
  assert.equal(result.objectives.find(item => item.id === "weeks").value,3);
  assert.equal(result.score,80);
});

test("no reference grade means level objectives stay incomplete", () => {
  const result = scoreChristmasParticipant([row(1,"2026-12-01")],challenge,null);
  assert.equal(result.objectives.find(item => item.id === "aboveLevel").completed,false);
});

import assert from "node:assert/strict";
import test from "node:test";
import { tallyTeamChallenge } from "./team-challenge-2027-routes.js";

test("le challenge compte les répétitions et agrège les montées des profils privés", () => {
  const entrant = { id: "1", nom: "Martin", prenom: "Lou", visible: true, team: "monte-tes-pieds" };
  const ranking = tallyTeamChallenge([
    { ...entrant, ascents: 2, styleRealisation: "a_vue" },
    { ...entrant, ascents: 1, styleRealisation: "avec_repos" },
    { ...entrant, ascents: 10, styleRealisation: "projet" },
    { ...entrant, id: "2", visible: false, ascents: 3, styleRealisation: "moulinette" },
    { ...entrant, id: "3", team: "pousse-sur-tes-jambes", ascents: 0, styleRealisation: null },
  ]);

  assert.equal(ranking[0].metres, 60);
  assert.equal(ranking[0].memberCount, 2);
  assert.deepEqual(ranking[0].members, [{ id: "1", prenom: "Lou", nom: "Martin", metres: 30 }]);
  assert.equal(ranking[1].metres, 0);
  assert.equal(ranking[1].members[0].metres, 0);
});

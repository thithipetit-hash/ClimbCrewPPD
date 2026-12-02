import test from "node:test";
import assert from "node:assert/strict";
import { monthlyCprEntries, monthlyCprBadgeDescriptor } from "../src/lib/monthly-cpr.js";

test("monthly table re-ranks filtered entries and shows raw progression", () => {
  const ranking = [
    { participantId:"1", participant:{id:"1",sexe:"h"},delta:2,startCpr:9,endCpr:11 },
    { participantId:"2", participant:{id:"2",sexe:"f"},delta:1,startCpr:10,endCpr:11 },
  ];
  const entries = monthlyCprEntries(ranking,{sex:"f"});
  assert.equal(entries.length,1);
  assert.equal(entries[0].rank,1);
  assert.equal(entries[0].displayValue,"+1,00 CPR");
});

test("monthly badge counts distinct earned months and is pending before the first win", () => {
  assert.equal(monthlyCprBadgeDescriptor([]).earned,false);
  const badge=monthlyCprBadgeDescriptor([{month:"2026-12",delta:1},{month:"2026-12",delta:1},{month:"2027-01",delta:2}]);
  assert.equal(badge.count,2);
  assert.equal(badge.earned,true);
  assert.match(badge.condition,/décembre 2026/);
});

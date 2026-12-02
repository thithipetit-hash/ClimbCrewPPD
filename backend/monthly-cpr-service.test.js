import test from "node:test";
import assert from "node:assert/strict";
import { calculateMonthlyCprRanking, monthlyCprBounds, monthlyCprWinners, finalizeMonthlyCpr, listMonthlyCprBadges } from "./monthly-cpr-service.js";
import { availableCprMonths } from "../shared/monthly-cpr.js";

const now = new Date("2027-01-01T00:05:00+01:00");
const row = (participantId, dateRealisation, cotationReference, extra = {}) => ({
  id: participantId + dateRealisation, participantId, dateRealisation,
  voieId: cotationReference, cotationReference, styleRealisation: "flash",
  modeRealisation: "en_tete", ...extra,
});
const improving = id => [row(id,"2026-11-25","5c"), row(id,"2026-12-15","6a")];

test("calendar months use Paris midnight and start with December 2026", () => {
  assert.deepEqual(availableCprMonths(now), ["2027-01","2026-12"]);
  assert.equal(monthlyCprBounds("2026-12", now).end, "2026-12-31");
  assert.equal(monthlyCprBounds("2027-01", now).end, "2027-01-01");
  assert.equal(monthlyCprBounds("2028-02", new Date("2028-03-01T12:00Z")).end, "2028-02-29");
});

test("reuses raw CPR, shares ties, excludes missing reference, reset and failed attempts", () => {
  const rows = [...improving("1"), ...improving("2"),
    row("3","2026-12-01","6a"),
    ...improving("4").map(item => ({ ...item, resetAt: "2026-12-01T09:00Z" })),
    row("5","2026-11-25","5c"), row("5","2026-12-02","6a",{ styleRealisation: "projet" }),
    row("6","2026-11-25","6a"), row("6","2026-12-01","5c"),
    row("1","2027-01-01","7a"),
  ];
  const ranking = calculateMonthlyCprRanking(rows, "2026-12", now);
  assert.deepEqual(ranking.map(x => [x.participantId,x.rank,x.delta]), [["1",1,1],["2",1,1],["6",3,-1]]);
  assert.equal(ranking[0].startCpr, 11);
  assert.equal(ranking[0].endCpr, 12);
  assert.equal(monthlyCprWinners(ranking).length, 2);
  assert.deepEqual(monthlyCprWinners([{ rank: 1, delta: 0 }]), []);
});

test("closure is atomic and idempotent and only closed months can award badges", async () => {
  let claimed = false;
  const queries = [];
  const client = { release() {}, async query(sql) {
    queries.push(sql);
    if (sql.startsWith("insert into monthly_cpr_periods")) {
      if (claimed) return { rowCount: 0 };
      claimed = true; return { rowCount: 1 };
    }
    if (sql.startsWith("select r.id")) return { rows: improving("1") };
    if (sql.startsWith("insert into participant_badges")) return { rowCount: 1 };
    return { rowCount: 1, rows: [] };
  } };
  const pool = { connect: async () => client };
  assert.equal(await finalizeMonthlyCpr(pool,"2027-01",now), false);
  assert.equal(await finalizeMonthlyCpr(pool,"2026-12",now), true);
  assert.equal(await finalizeMonthlyCpr(pool,"2026-12",now), false);
  assert.equal(queries.filter(sql => sql.startsWith("insert into participant_badges")).length, 1);
  assert.equal(queries.filter(sql => sql.startsWith("insert into chat_messages")).length, 1);
  assert.equal(queries.filter(sql => sql === "commit").length, 2);
});

test("private badges are accessible only to their owner or administrators", async () => {
  const access = [];
  const db = { async query(sql, params) {
    assert.match(sql, /profile_public is not false or \$3::boolean/);
    access.push(params[2]); return { rows: [] };
  } };
  await listMonthlyCprBadges(db, 1, { participantId: 2 });
  await listMonthlyCprBadges(db, 1, { participantId: 1 });
  await listMonthlyCprBadges(db, 1, { role: "admin" });
  assert.deepEqual(access, [false,true,true]);
});

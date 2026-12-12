import { parisDay } from "../shared/monthly-cpr.js";
import { getRealisationCriterion, isSuccessfulRealisation } from "../shared/realisation-mode.js";

const CHALLENGE_START = "2027-01-01";
const CHALLENGE_END = "2027-12-31";
const METRES_PER_ASCENT = 10;
const TEAMS = [
  { id: "monte-tes-pieds", name: "Monte tes pieds" },
  { id: "pousse-sur-tes-jambes", name: "Pousse sur tes jambes" },
];

export function tallyTeamChallenge(rows) {
  const membersById = new Map();
  const teams = new Map(TEAMS.map((team) => [
    team.id, { ...team, metres: 0, memberCount: 0, members: [] },
  ]));

  for (const row of rows) {
    const team = teams.get(row.team);
    let member = membersById.get(row.id);
    if (!member) {
      member = { id: row.id, prenom: row.prenom, nom: row.nom, metres: 0 };
      membersById.set(row.id, member);
      team.memberCount += 1;
      if (row.visible) team.members.push(member);
    }
    if (isSuccessfulRealisation(row) || getRealisationCriterion(row) === "avec_repos") {
      const metres = Number(row.ascents) * METRES_PER_ASCENT;
      member.metres += metres;
      team.metres += metres;
    }
  }

  for (const team of teams.values()) {
    team.members.sort((a, b) => b.metres - a.metres
      || a.nom.localeCompare(b.nom, "fr") || a.prenom.localeCompare(b.prenom, "fr"));
  }
  return [...teams.values()].sort((a, b) => b.metres - a.metres);
}

export function installTeamChallenge2027Routes(app, { requireAuth, pool }) {
  app.get("/team-challenge-2027", requireAuth, async (req, res, next) => {
    try {
      const today = parisDay();
      const until = today < CHALLENGE_END ? today : CHALLENGE_END;
      const { rows } = await pool.query(`
        select p.id::text as id, p.prenom, p.nom, membership.team,
               (p.profile_public or p.id = $1::bigint) as visible,
               r.style_realisation as "styleRealisation", count(r.id)::int as ascents
        from team_challenge_2027_members membership
        join participants p on p.id = membership.participant_id
        left join realisations r on r.participant_id::text = p.id::text
          and r.date_realisation between $2::date and $3::date
        group by p.id, membership.team, r.style_realisation
      `, [req.auth.user.participantId, CHALLENGE_START, until]);
      res.json({ teams: tallyTeamChallenge(rows), startsOn: CHALLENGE_START });
    } catch (error) {
      next(error);
    }
  });

  app.get("/team-challenge-2027/members/:id", requireAuth, async (req, res, next) => {
    const { id } = req.params;
    if (!/^\d{1,19}$/.test(id) || BigInt(id) > 9223372036854775807n) {
      return res.status(400).json({ error: "Participant invalide." });
    }
    try {
      const { rows } = await pool.query(`
        select membership.team
        from team_challenge_2027_members membership
        join participants p on p.id = membership.participant_id
        where p.id = $1::bigint and (p.profile_public or p.id = $2::bigint)
      `, [id, req.auth.user.participantId]);
      const team = TEAMS.find(({ id: teamId }) => teamId === rows[0]?.team);
      return res.json({ name: team?.name ?? null });
    } catch (error) {
      return next(error);
    }
  });
}

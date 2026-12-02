import { calculateCpr } from "../shared/cpr.js";
import { GRADES } from "../shared/climbing-grades.js";
import { isSuccessfulRealisation, isSuccessfulLeadRealisation } from "../shared/realisation-mode.js";
import { getFfmeAgeCategory, getFfmeSeasonYear } from "../shared/ffme-age-categories.js";

export const CHRISTMAS_KIND = "christmas-2026";
export const CHRISTMAS_OBJECTIVES = [
  ["routes5", "5 voies différentes", 5, 10],
  ["routes10", "10 voies différentes", 10, 15],
  ["routes15", "15 voies différentes", 15, 20],
  ["routes20", "20 voies différentes", 20, 25],
  ["colors", "5 couleurs différentes", 5, 15],
  ["lead", "3 voies différentes en tête", 3, 15],
  ["newRoutes", "3 voies jamais réussies auparavant", 3, 20],
  ["atLevel", "3 voies de mon niveau ou supérieur", 3, 20],
  ["aboveLevel", "Une voie au-dessus de mon niveau", 1, 30],
  ["weeks", "Grimper durant 3 semaines distinctes", 3, 30],
].map(([id, label, target, points]) => ({ id, label, target, points }));

export function christmasProgress(values = {}) {
  const objectives = CHRISTMAS_OBJECTIVES.map(objective => {
    const value = Math.min(objective.target, values[objective.id] || 0);
    return { ...objective, value, completed: value >= objective.target };
  });
  const score = objectives.reduce((sum, objective) => sum + (objective.completed ? objective.points : 0), 0);
  return { objectives, score, tier: score >= 200 ? "diamant" : score >= 150 ? "or" : score >= 100 ? "argent" : score >= 50 ? "bronze" : null };
}

function weekKey(day) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

export function scoreChristmasParticipant(rows, challenge, reference) {
  const prior = rows.filter(row => row.dateRealisation < challenge.startsOn);
  const current = rows.filter(row => row.dateRealisation >= challenge.startsOn && row.dateRealisation <= challenge.endsOn);
  const successful = current.filter(isSuccessfulRealisation);
  const routes = new Set(successful.map(row => row.voieId));
  const previous = new Set(prior.filter(isSuccessfulRealisation).map(row => row.voieId));
  const lead = new Set(successful.filter(row => isSuccessfulLeadRealisation(row, row)).map(row => row.voieId));
  const colors = new Set(successful.map(row => String(row.color || "").trim().toLowerCase()).filter(Boolean));
  const referenceIndex = GRADES.indexOf(reference);
  const atLevel = new Set(successful.filter(row => referenceIndex >= 0 && GRADES.indexOf(row.cotationAjustee || row.cotationReference) >= referenceIndex).map(row => row.voieId));
  const aboveLevel = new Set(successful.filter(row => referenceIndex >= 0 && GRADES.indexOf(row.cotationAjustee || row.cotationReference) > referenceIndex).map(row => row.voieId));
  return { ...christmasProgress({ routes5: routes.size, routes10: routes.size, routes15: routes.size, routes20: routes.size, colors: colors.size, lead: lead.size, newRoutes: [...routes].filter(id => !previous.has(id)).length, atLevel: atLevel.size, aboveLevel: aboveLevel.size, weeks: new Set(current.map(row => weekKey(row.dateRealisation))).size }), reference, leadCount: lead.size, completedRouteIds: [...routes], finalScoringAt: current.map(row => row.dateRealisation).sort().at(-1) || null };
}

export async function calculateChristmasRanking(db, challenge) {
  const result = await db.query(
    `select r.id, r.participant_id::text as "participantId", r.voie_id::text as "voieId",
      r.date_realisation::text as "dateRealisation", r.created_at as "createdAt",
      r.style_realisation as "styleRealisation", r.mode_realisation as "modeRealisation",
      p.nom, p.prenom, p.annee_naissance as "birthYear", p.cpr_reset_at as "resetAt",
      v.couleur_prises as color, v.cotation_ajustee as "cotationAjustee",
      v.cotation_reference as "cotationReference", v.moulinette_only as "moulinetteOnly"
      from realisations r join participants p on p.id::text = r.participant_id::text
      join routes v on v.id::text = r.voie_id::text
      where r.date_realisation <= $2::date and r.participant_id::text in
      (select participant_id::text from realisations where date_realisation between $1::date and $2::date)`,
    [challenge.startsOn, challenge.endsOn]
  );
  const groups = new Map();
  for (const row of result.rows) {
    if (!groups.has(row.participantId)) groups.set(row.participantId, []);
    groups.get(row.participantId).push(row);
  }
  const ranking = [];
  for (const [participantId, rows] of groups) {
    const first = rows[0];
    const now = Date.parse(challenge.startsOn + "T00:00:00Z") - 1;
    const routesById = Object.fromEntries(rows.map(row => [row.voieId, row]));
    const resetAt = first.resetAt && new Date(first.resetAt).getTime() <= now ? first.resetAt : null;
    const reference = calculateCpr({ realisations: rows.filter(row => row.dateRealisation < challenge.startsOn), routesById, grades: GRADES, isSuccessful: isSuccessfulRealisation, now, resetAt }).currentGrade;
    ranking.push({ participantId, participantName: [first.prenom, first.nom].filter(Boolean).join(" "), category: getFfmeAgeCategory(first.birthYear, getFfmeSeasonYear(new Date(challenge.startsOn))), ...scoreChristmasParticipant(rows, challenge, reference) });
  }
  ranking.sort((a,b) => b.score-a.score || b.leadCount-a.leadCount || b.completedRouteIds.length-a.completedRouteIds.length || a.participantId.localeCompare(b.participantId));
  return ranking.map((entry,index) => ({...entry, rank:index+1}));
}

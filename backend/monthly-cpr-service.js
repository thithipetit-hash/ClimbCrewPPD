import { calculateCpr } from "../shared/cpr.js";
import { GRADES } from "../shared/climbing-grades.js";
import { isSuccessfulRealisation } from "../shared/realisation-mode.js";
import { getFfmeAgeCategory } from "../shared/ffme-age-categories.js";
import {
  availableCprMonths, nextCprMonth, parisDay, rankCprProgress, MONTHLY_CPR_BADGE,
} from "../shared/monthly-cpr.js";
import { markSchedulerHealthy, markSchedulerDegraded } from "./scheduler-health.js";

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
let timer;

export function monthlyCprBounds(month, now = new Date()) {
  const start = month + "-01";
  const next = nextCprMonth(month) + "-01";
  const today = parisDay(now);
  const end = today < next ? today : new Date(Date.parse(next) - DAY_MS).toISOString().slice(0, 10);
  // Les réalisations sont des dates civiles, sans heure : observer la fin de journée.
  return { start, end, startTime: Date.parse(start) - 1, endTime: Date.parse(end) + DAY_MS - 1 };
}

export function calculateMonthlyCprRanking(rows, month, now = new Date()) {
  const { start, end, startTime, endTime } = monthlyCprBounds(month, now);
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.participantId)) groups.set(row.participantId, []);
    groups.get(row.participantId).push(row);
  }
  const entries = [];
  for (const [participantId, realisations] of groups) {
    const first = realisations[0];
    const resetAt = first.resetAt || null;
    // Un reset rend les deux mesures non comparables. Le dernier reset connu
    // postérieur au début interdit aussi une reconstitution tardive ambiguë.
    if (resetAt && parisDay(new Date(resetAt)) >= start) continue;
    if (!realisations.some(row => row.dateRealisation >= start && row.dateRealisation <= end && isSuccessfulRealisation(row))) continue;
    const routesById = Object.fromEntries(realisations.map(row => [row.voieId, row]));
    const options = { realisations, routesById, grades: GRADES, isSuccessful: isSuccessfulRealisation, resetAt };
    const before = calculateCpr({ ...options, now: startTime });
    const after = calculateCpr({ ...options, now: endTime });
    if (before.averageIndex === null || after.averageIndex === null) continue;
    const delta = Number((after.averageIndex - before.averageIndex).toFixed(2));
    entries.push({ participantId, startCpr: before.averageIndex, endCpr: after.averageIndex, delta: delta || 0 });
  }
  return rankCprProgress(entries);
}

async function liveRanking(db, month, now) {
  const { start, end } = monthlyCprBounds(month, now);
  const { rows } = await db.query(
    'select r.id, r.participant_id::text as "participantId", r.voie_id::text as "voieId", '
    + 'r.date_realisation::text as "dateRealisation", r.created_at as "createdAt", '
    + 'r.style_realisation as "styleRealisation", r.mode_realisation as "modeRealisation", '
    + 'p.cpr_reset_at as "resetAt", v.cotation_ajustee as "cotationAjustee", '
    + 'v.cotation_reference as "cotationReference", v.moulinette_only as "moulinetteOnly" '
    + 'from realisations r join participants p on p.id::text = r.participant_id::text '
    + 'join routes v on v.id::text = r.voie_id::text '
    + 'where p.profile_public is not false and r.date_realisation between ($1::date - 90) and $2::date',
    [start, end],
  );
  return calculateMonthlyCprRanking(rows, month, now);
}

export function monthlyCprWinners(ranking) {
  return ranking.filter(entry => entry.rank === 1 && entry.delta > 0);
}

export async function finalizeMonthlyCpr(pool, month, now = new Date()) {
  if (!availableCprMonths(now).slice(1).includes(month)) return false;
  const client = await pool.connect();
  try {
    await client.query("begin");
    const start = month + "-01";
    // La clé primaire sérialise les clôtures concurrentes ; la récompense et
    // tous les résultats deviennent visibles dans la même transaction.
    const claim = await client.query(
      "insert into monthly_cpr_periods(month_start) values ($1::date) on conflict do nothing returning month_start",
      [start],
    );
    if (!claim.rowCount) {
      await client.query("commit");
      return false;
    }
    const ranking = await liveRanking(client, month, now);
    for (const entry of ranking) {
      await client.query(
        "insert into monthly_cpr_results(month_start,participant_id,start_cpr,end_cpr,delta,rank) values ($1::date,$2::bigint,$3,$4,$5,$6)",
        [start, entry.participantId, entry.startCpr, entry.endCpr, entry.delta, entry.rank],
      );
    }
    for (const entry of monthlyCprWinners(ranking)) {
      const award = await client.query(
        "insert into participant_badges(participant_id,badge_type,label,source_type,source_id,metadata) "
        + "values ($1::bigint,$2,'Progression CPR du mois','monthly_cpr',$3,$4::jsonb) "
        + "on conflict (participant_id,badge_type,source_type,source_id) do nothing returning id",
        [entry.participantId, MONTHLY_CPR_BADGE, month, JSON.stringify({ month, delta: entry.delta, rank: entry.rank })],
      );
      if (award.rowCount) {
        await client.query(
          "insert into chat_messages(participant_id,message,kind,event_type,event_ref) "
          + "select id,$2,'system','badge',$3 from participants where id=$1::bigint and profile_public is not false",
          [entry.participantId, "🏅 Badge Progression CPR du mois remporté (" + month + ") !", "monthly-cpr:" + month + ":" + entry.participantId],
        );
      }
    }
    await client.query("commit");
    return true;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function finalizePastMonths(pool, now = new Date()) {
  const { rows } = await pool.query("select to_char(month_start,'YYYY-MM') as month from monthly_cpr_periods");
  const finalized = new Set(rows.map(row => row.month));
  for (const month of availableCprMonths(now).slice(1).reverse()) {
    if (!finalized.has(month)) await finalizeMonthlyCpr(pool, month, now);
  }
}

export async function startMonthlyCprScheduler(pool) {
  if (timer) return;
  let running = false;
  async function sweep() {
    if (running) return;
    running = true;
    try {
      await finalizePastMonths(pool);
      markSchedulerHealthy("monthly-cpr");
    } catch (error) {
      markSchedulerDegraded("monthly-cpr");
      console.error("Clôture mensuelle CPR impossible :", error);
    } finally {
      running = false;
    }
  }
  timer = setInterval(sweep, HOUR_MS);
  timer.unref?.();
  await sweep();
}

export async function getMonthlyCprRanking(db, month, now = new Date()) {
  const months = availableCprMonths(now);
  if (!months.includes(month)) throw new RangeError("Mois de progression CPR invalide.");
  const finalized = await db.query("select 1 from monthly_cpr_periods where month_start=$1::date", [month + "-01"]);
  let ranking = [];
  let status = "pending";
  if (finalized.rowCount) {
    status = "final";
    const { rows } = await db.query(
      'select participant_id::text as "participantId",start_cpr as "startCpr",end_cpr as "endCpr",delta::float8 as delta,rank '
      + "from monthly_cpr_results where month_start=$1::date order by rank,participant_id",
      [month + "-01"],
    );
    ranking = rows;
  } else if (month === months[0]) {
    status = "live";
    ranking = await liveRanking(db, month, now);
  }
  const ids = ranking.map(entry => entry.participantId);
  const { rows } = await db.query(
    'select id::text,nom,prenom,sexe,passport,passport_decouverte as "passportDecouverte",annee_naissance '
    + "from participants where id::text=any($1::text[]) and profile_public is not false",
    [ids],
  );
  const participants = new Map(rows.map(({ annee_naissance, ...participant }) => [
    participant.id, { ...participant, categorieFfme: getFfmeAgeCategory(annee_naissance) },
  ]));
  return { month, months, status, ranking: ranking.filter(entry => participants.has(entry.participantId))
    .map(entry => ({ ...entry, participant: participants.get(entry.participantId) })) };
}

export async function listMonthlyCprBadges(db, participantId, viewer) {
  const canReadPrivate = viewer?.role === "admin" || String(viewer?.participantId) === String(participantId);
  const { rows } = await db.query(
    'select pb.source_id as month,pb.metadata from participant_badges pb join participants p on p.id=pb.participant_id '
    + "where pb.participant_id=$1::bigint and pb.badge_type=$2 and pb.source_type='monthly_cpr' "
    + "and (p.profile_public is not false or $3::boolean) order by pb.source_id desc",
    [participantId, MONTHLY_CPR_BADGE, canReadPrivate],
  );
  return rows.map(row => ({ month: row.month, delta: row.metadata.delta }));
}

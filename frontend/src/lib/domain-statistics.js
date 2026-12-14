import { calculateCpr, filterCprRealisations } from "../../../shared/cpr.js";
import { GRADES } from "../../../shared/climbing-grades.js";
import { getRealisationWeight, isSuccessfulLeadRealisation, isSuccessfulRealisation } from "./realisation-mode.js";
import { fullName, gradeToIndex, indexToGrade, formatPoints } from "./domain-format.js";

export function calculateSimpleCpr(realisations, routesById, now = Date.now(), resetAt = null) {
  return calculateCpr({
    realisations,
    routesById,
    grades: GRADES,
    isSuccessful: isSuccessfulRealisation,
    now,
    resetAt,
  });
}

/**
 * Reconstitue le CPR Club après chaque journée comportant une réalisation.
 * La formule reste strictement celle de calculateSimpleCpr : seule la date
 * d'observation change afin de produire une courbe historique cohérente.
 */
export function calculateCprHistory(realisations, routesById, now = Date.now(), resetAt = null) {
  const validRealisations = filterCprRealisations(realisations, resetAt)
    .filter((realisation) => Number.isFinite(new Date(realisation.dateRealisation).getTime()))
    .filter((realisation) => new Date(realisation.dateRealisation).getTime() <= now);

  const dates = [...new Set(validRealisations.map((realisation) => (
    String(realisation.dateRealisation).slice(0, 10)
  )))].sort();

  return dates.map((date) => {
    const observationTime = new Date(`${date}T23:59:59`).getTime();
    const cpr = calculateSimpleCpr(validRealisations, routesById, observationTime, resetAt);
    const dayRealisations = validRealisations.filter((realisation) => (
      String(realisation.dateRealisation).slice(0, 10) === date
    ));

    return {
      date,
      timestamp: observationTime,
      currentGrade: cpr.currentGrade,
      averageIndex: cpr.averageIndex,
      includedIds: cpr.timeline.map((item) => String(item.id)),
      realisationIds: dayRealisations.map((item) => String(item.id)),
    };
  }).filter((point) => point.currentGrade && Number.isFinite(point.averageIndex));
}

export function weightedMedian(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => gradeToIndex(a.grade) - gradeToIndex(b.grade));
  const total = sorted.reduce((sum, item) => sum + item.weight, 0);
  let cumulative = 0;
  for (const item of sorted) {
    cumulative += item.weight;
    if (cumulative >= total / 2) return item.grade;
  }
  return sorted[sorted.length - 1].grade;
}

/**
 * Statistiques des réalisations en tête par cotation de voie.
 */
export function calculateLeadRealisationStats(routes, realisations, routesById) {
  const routesByGrade = Object.fromEntries(GRADES.map((grade) => [grade, 0]));
  const leadsByGrade = Object.fromEntries(GRADES.map((grade) => [grade, 0]));

  routes.forEach((route) => {
    const routeGrade = route.cotationAjustee || route.cotationReference;
    if (Object.hasOwn(routesByGrade, routeGrade)) routesByGrade[routeGrade] += 1;
  });

  const successfulLeadRealisations = realisations.filter((realisation) => (
    isSuccessfulLeadRealisation(realisation, routesById[realisation.voieId])
  ));

  successfulLeadRealisations.forEach((realisation) => {
    const route = routesById[realisation.voieId];
    const routeGrade = route?.cotationAjustee || route?.cotationReference;
    if (Object.hasOwn(leadsByGrade, routeGrade)) leadsByGrade[routeGrade] += 1;
  });

  return {
    total: successfulLeadRealisations.length,
    byGrade: GRADES
      .filter((grade) => routesByGrade[grade] > 0)
      .map((grade) => {
        const routeCount = routesByGrade[grade];
        const leadCount = leadsByGrade[grade];
        return {
          grade,
          routeCount,
          leadCount,
          ratio: leadCount / routeCount,
        };
      }),
  };
}

/**
 * Chaque voie distribue 1000 points entre les grimpeurs qui l'ont réalisée en tête.
 */
export function calculateLeadPoints(participants, routes, realisations) {
  const points = Object.fromEntries(participants.map((participant) => [participant.id, 0]));

  routes.forEach((route) => {
    const leadClimbers = new Set(
      realisations
        .filter((realisation) => (
          String(realisation.voieId) === String(route.id)
          && isSuccessfulLeadRealisation(realisation, route)
        ))
        .map((realisation) => String(realisation.participantId))
    );

    if (leadClimbers.size === 0) return;
    const share = 1000 / leadClimbers.size;

    leadClimbers.forEach((participantId) => {
      points[participantId] = (points[participantId] || 0) + share;
    });
  });

  return points;
}

/**
 * Agrège les cotations proposées par voie (moyenne, médiane, consensus pondéré par le CPR).
 */
export function calculateRouteAggregates(routes, realisations, cprByParticipantId) {
  return Object.fromEntries(
    routes.map((route) => {
      const proposals = realisations
        .filter((realisation) => realisation.voieId === route.id && realisation.cotationProposee)
        .map((realisation) => {
          const cprIndex = cprByParticipantId[realisation.participantId]?.averageIndex;
          const normalizedCpr = Number.isFinite(cprIndex)
            ? Math.max(0, Math.min(GRADES.length - 1, cprIndex)) / (GRADES.length - 1)
            : 0;

          return {
            grade: realisation.cotationProposee,
            realisation,
            consensusWeight: 1 + normalizedCpr,
          };
        });

      const weightedProposals = proposals.map((proposal) => ({ grade: proposal.grade, weight: getRealisationWeight(proposal.realisation, route) }));

      const distribution = GRADES.filter((g) => proposals.some((p) => p.grade === g)).map((g) => ({
        grade: g,
        count: proposals.filter((p) => p.grade === g).length,
      }));

      const averageIndex = proposals.length
        ? proposals.reduce((sum, p) => sum + gradeToIndex(p.grade), 0) / proposals.length
        : null;

      const medianGrade = proposals.length
        ? indexToGrade([...proposals].map((p) => gradeToIndex(p.grade)).sort((a, b) => a - b)[Math.floor((proposals.length - 1) / 2)])
        : null;

      const consensusWeightTotal = proposals.reduce((sum, proposal) => sum + proposal.consensusWeight, 0);
      const consensusIndex = consensusWeightTotal
        ? proposals.reduce(
            (sum, proposal) => sum + (gradeToIndex(proposal.grade) * proposal.consensusWeight),
            0
          ) / consensusWeightTotal
        : null;

      return [route.id, {
        count: proposals.length,
        averageGrade: averageIndex === null ? null : indexToGrade(Math.round(averageIndex)),
        medianGrade,
        weightedMedianGrade: proposals.length >= 5 ? weightedMedian(weightedProposals) : null,
        consensusGrade: consensusIndex === null ? null : indexToGrade(Math.round(consensusIndex)),
        consensusIndex,
        distribution,
      }];
    })
  );
}

/**
 * Classements publics du Tableau d’honneur. `participants` doit déjà être filtré
 * (par exemple par sexe) par l'appelant. Seules les personnes inscrites à au
 * moins une séance sont classées, y compris lorsqu'elles ont une valeur nulle.
 */
export function calculateWallOfFameCategories({
  participants,
  realisations,
  routesById,
  cprByParticipantId,
  pointsByParticipantId,
  participationCount,
}) {
  const rankedParticipants = participants.filter((participant) => (
    Number(participationCount?.[participant.id] || 0) > 0
  ));

  const successfulRealisationsFor = (participantId) => realisations
    .filter((realisation) => String(realisation.participantId) === String(participantId))
    .filter(isSuccessfulRealisation);

  const distinctRoutesFor = (participantId, predicate) => new Set(
    realisations
      .filter((realisation) => String(realisation.participantId) === String(participantId))
      .filter(predicate)
      .map((realisation) => String(realisation.voieId))
  ).size;

  const sessionRouteSetsFor = (participantId) => {
    const groups = new Map();
    successfulRealisationsFor(participantId).forEach((realisation) => {
      const sessionKey = realisation.sessionId || String(realisation.dateRealisation || "").slice(0, 10);
      if (!sessionKey) return;
      if (!groups.has(sessionKey)) groups.set(sessionKey, new Set());
      groups.get(sessionKey).add(String(realisation.voieId));
    });
    return [...groups.values()];
  };

  const maxRoutesInSessionFor = (participantId) => {
    const routeSets = sessionRouteSetsFor(participantId);
    return routeSets.length ? Math.max(...routeSets.map((routeIds) => routeIds.size)) : 0;
  };

  const maxDifficultyInSessionFor = (participantId) => sessionRouteSetsFor(participantId).reduce((record, routeIds) => {
    const total = [...routeIds].reduce((sum, routeId) => {
      const route = routesById[routeId];
      const routeGrade = route?.cotationAjustee || route?.cotationReference;
      const gradeIndex = gradeToIndex(routeGrade);
      return sum + (gradeIndex >= 0 ? gradeIndex + 1 : 0);
    }, 0);
    return Math.max(record, total);
  }, 0);

  const buildRanking = ({ title, getValue, formatValue }) => {
    const sorted = rankedParticipants
      .map((participant) => ({ participant, value: getValue(participant) }))
      .filter((entry) => Number.isFinite(entry.value))
      .sort((a, b) => b.value - a.value || fullName(a.participant).localeCompare(fullName(b.participant), "fr"));

    let previousValue = null;
    let previousRank = 0;

    return {
      title,
      entries: sorted.map((entry, index) => {
        const rank = previousValue !== null && entry.value === previousValue ? previousRank : index + 1;
        previousValue = entry.value;
        previousRank = rank;
        return { ...entry, rank, displayValue: formatValue(entry.value, entry.participant) };
      }),
    };
  };

  return [
    buildRanking({
      title: "Meilleurs CPR",
      getValue: (participant) => {
        const averageIndex = cprByParticipantId[participant.id]?.averageIndex;
        return Number.isFinite(averageIndex) ? averageIndex : -1;
      },
      formatValue: (_value, participant) => cprByParticipantId[participant.id]?.currentGrade || "nc",
    }),
    buildRanking({
      title: "Plus de points",
      getValue: (participant) => pointsByParticipantId[participant.id] || 0,
      formatValue: (value) => `${formatPoints(value)} points`,
    }),
    buildRanking({
      title: "Plus de participations",
      getValue: (participant) => participationCount[participant.id] || 0,
      formatValue: (value) => `${value} séance${value > 1 ? "s" : ""}`,
    }),
    buildRanking({
      title: "Nombre total de voies",
      getValue: (participant) => successfulRealisationsFor(participant.id).length,
      formatValue: (value) => `${value} voie${value > 1 ? "s" : ""}`,
    }),
    buildRanking({
      title: "Maximum de voies en une séance",
      getValue: (participant) => maxRoutesInSessionFor(participant.id),
      formatValue: (value) => `${value} voie${value > 1 ? "s" : ""}`,
    }),
    buildRanking({
      title: "Difficulté cumulée en une séance",
      getValue: (participant) => maxDifficultyInSessionFor(participant.id),
      formatValue: (value) => `${value} point${value > 1 ? "s" : ""}`,
    }),
    buildRanking({
      title: "Voies distinctes réalisées",
      getValue: (participant) => distinctRoutesFor(participant.id, isSuccessfulRealisation),
      formatValue: (value) => `${value} voie${value > 1 ? "s" : ""}`,
    }),
    buildRanking({
      title: "Voies réalisées en tête",
      getValue: (participant) => distinctRoutesFor(
        participant.id,
        (realisation) => isSuccessfulLeadRealisation(realisation, routesById[realisation.voieId])
      ),
      formatValue: (value) => `${value} voie${value > 1 ? "s" : ""}`,
    }),
    buildRanking({
      title: "Champions du vol",
      getValue: (participant) => realisations.filter(
        (realisation) => String(realisation.participantId) === String(participant.id) && realisation.chute === true
      ).length,
      formatValue: (value) => `${value} vol${value > 1 ? "s" : ""}`,
    }),
  ];
}
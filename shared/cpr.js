import { getRealisationModeWeight } from "./realisation-mode.js";

/** Ignore les réalisations antérieures au dernier reset personnel du CPR. */
export function filterCprRealisations(realisations, resetAt = null) {
  if (!Array.isArray(realisations)) return [];
  const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  if (realisations.some((value) => !isRecord(value))) realisations = realisations.filter(isRecord);
  if (!resetAt) return realisations;
  const resetTime = new Date(resetAt).getTime();
  if (!Number.isFinite(resetTime)) return realisations;
  const resetDay = new Date(resetTime).toISOString().slice(0, 10);
  return realisations.filter((realisation) => {
    const createdTime = new Date(realisation.createdAt ?? realisation.created_at).getTime();
    const day = String(realisation.dateRealisation || "").slice(0, 10);
    return Number.isFinite(createdTime) && createdTime > resetTime && day >= resetDay;
  });
}

/**
 * CPR : meilleures realisations par voie, avec dates civiles AAAA-MM-JJ.
 * A score egal, la date civile la plus recente est prioritaire.
 */
export function calculateCpr({
  realisations,
  routesById,
  grades,
  isSuccessful,
  now = Date.now(),
  windowDays = 90,
  maxRealisations = 10,
  resetAt = null,
}) {
  const cutoff = now - (windowDays * 24 * 60 * 60 * 1000);
  const gradeToIndex = (grade) => grades.indexOf(grade);
  const indexToGrade = (index) => grades[Math.max(0, Math.min(grades.length - 1, index))];

  const rankedRealisations = filterCprRealisations(realisations, resetAt)
    .map((realisation) => {
      const route = routesById[realisation.voieId];
      const timestamp = new Date(realisation.dateRealisation).getTime();
      if (!route || !Number.isFinite(timestamp) || timestamp < cutoff || timestamp > now) return null;
      if (!isSuccessful(realisation, route)) return null;
      const grade = route.cotationAjustee || route.cotationReference;
      const gradeIndex = gradeToIndex(grade);
      if (gradeIndex < 0) return null;
      const modeWeight = getRealisationModeWeight(realisation, route);
      return {
        routeId: String(realisation.voieId),
        id: realisation.id,
        date: realisation.dateRealisation,
        grade,
        weightedIndex: gradeIndex * modeWeight,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.weightedIndex - a.weightedIndex || b.date.localeCompare(a.date));

  const seenRoutes = new Set();
  const bestRecent = rankedRealisations
    .filter(({ routeId }) => {
      if (seenRoutes.has(routeId)) return false;
      seenRoutes.add(routeId);
      return true;
    })
    .slice(0, maxRealisations)
    .map(({ routeId, ...item }) => item);

  if (!bestRecent.length) return { currentGrade: null, averageIndex: null, timeline: [] };
  const averageIndex = bestRecent.reduce((sum, item) => sum + item.weightedIndex, 0) / bestRecent.length;
  return { currentGrade: indexToGrade(Math.round(averageIndex)), averageIndex, timeline: bestRecent };
}

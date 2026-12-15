import { fullName, gradeToIndex, normalizeRopeNumber } from "./domain.js";
import { realisationQualityScore } from "./profile-physical.js";

export function sortParticipantsForProfile(participants, myParticipantId) {
  return [...participants].sort((a, b) => {
    const aIsMe = String(a.id) === String(myParticipantId || "");
    const bIsMe = String(b.id) === String(myParticipantId || "");
    if (aIsMe !== bIsMe) return aIsMe ? -1 : 1;
    return fullName(a).localeCompare(fullName(b), "fr");
  });
}

export function sortRealisationsForDisplay(realisations, routesById, sortBy, bestIds = new Set()) {
  return [...realisations].sort((a, b) => {
    const dateOrder = String(b.dateRealisation || "").localeCompare(String(a.dateRealisation || ""));
    if (sortBy === "date") return dateOrder;

    const routeA = routesById[a.voieId];
    const routeB = routesById[b.voieId];

    if (sortBy === "rope") {
      const ropeOrder = normalizeRopeNumber(routeA?.numeroCorde) - normalizeRopeNumber(routeB?.numeroCorde);
      return ropeOrder || dateOrder;
    }

    if (sortBy === "best") {
      const bestOrder = Number(bestIds.has(String(b.id))) - Number(bestIds.has(String(a.id)));
      if (bestOrder) return bestOrder;
      const qualityOrder = realisationQualityScore(b, routeB) - realisationQualityScore(a, routeA);
      return qualityOrder || dateOrder;
    }

    if (sortBy === "difficulty") {
      const gradeA = routeA?.cotationAjustee || routeA?.cotationReference || "";
      const gradeB = routeB?.cotationAjustee || routeB?.cotationReference || "";
      const gradeOrder = gradeToIndex(gradeB) - gradeToIndex(gradeA);
      return gradeOrder || normalizeRopeNumber(routeA?.numeroCorde) - normalizeRopeNumber(routeB?.numeroCorde) || dateOrder;
    }

    return dateOrder;
  });
}

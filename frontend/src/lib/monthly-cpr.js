import { MONTHLY_CPR_BADGE, rankCprProgress } from "../../../shared/monthly-cpr.js";
import { filterWallOfFameParticipants } from "./wall-of-fame-filters.js";

const numberFormat = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthFormat = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

export function formatCprMonth(month) {
  return month ? monthFormat.format(new Date(month + "-01T00:00:00Z")) : "";
}

export function formatCprDelta(delta) {
  return (delta > 0 ? "+" : "") + numberFormat.format(delta);
}

export function monthlyCprEntries(ranking = [], filters = {}) {
  const allowed = new Set(filterWallOfFameParticipants(ranking.map(entry => entry.participant), filters).map(p => String(p.id)));
  return rankCprProgress(ranking.filter(entry => allowed.has(String(entry.participantId))))
    .map(entry => ({
      ...entry,
      displayValue: formatCprDelta(entry.delta) + " CPR",
      detail: numberFormat.format(entry.startCpr) + " → " + numberFormat.format(entry.endCpr),
    }));
}

export function monthlyCprBadgeDescriptor(items = []) {
  const history = [...new Map(items.map(item => [item.month, item])).values()];
  return {
    id: MONTHLY_CPR_BADGE,
    name: "Progression CPR du mois",
    family: "prestige",
    shape: "ribbon",
    symbol: "↑",
    earned: history.length > 0,
    count: history.length,
    condition: "Obtenir la plus forte progression positive de CPR brut sur un mois civil. Badge cumulable ; les ex æquo sont récompensés."
      + (history.length ? "\n" + history.map(item => formatCprMonth(item.month) + " : " + formatCprDelta(item.delta) + " CPR").join("\n") : ""),
  };
}

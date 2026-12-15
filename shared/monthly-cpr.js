export const FIRST_CPR_MONTH = "2026-12";
export const MONTHLY_CPR_BADGE = "monthly_cpr_progress";

export function parisDay(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(now);
}

export function nextCprMonth(month) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 7);
}

export function availableCprMonths(now = new Date()) {
  const current = parisDay(now).slice(0, 7);
  const months = [];
  for (let month = FIRST_CPR_MONTH; month <= current; month = nextCprMonth(month)) {
    months.push(month);
  }
  return months.reverse();
}

/**
 * Classement par progression decroissante, ex aequo au meme rang.
 * Le tableau fourni reste inchange ; le departage technique est stable par identifiant.
 * @template {{participantId: string | number, delta: number}} T
 * @param {T[]} entries
 * @returns {(T & {rank: number})[]}
 */
export function rankCprProgress(entries) {
  const sorted = [...entries].sort((a, b) => b.delta - a.delta
    || String(a.participantId).localeCompare(String(b.participantId), "en"));
  let rank = 0;
  let previousDelta = null;
  return sorted.map((entry, index) => {
    if (entry.delta !== previousDelta) rank = index + 1;
    previousDelta = entry.delta;
    return { ...entry, rank };
  });
}

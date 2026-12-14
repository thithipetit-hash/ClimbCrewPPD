/**
 * Règle métier partagée du statut par défaut d'une séance.
 *
 * - mardi midi et jeudi midi : séance encadrée ;
 * - tous les autres créneaux : séance libre.
 *
 * Ce module est volontairement indépendant de React, Express et PostgreSQL afin
 * d'être utilisable par le frontend et le backend sans créer de dépendance entre
 * leurs arborescences respectives.
 */
/**
 * @param {unknown} date Date civile au format AAAA-MM-JJ.
 * @param {unknown} slot Créneau horaire.
 * @returns {"encadree" | "libre"} Statut par défaut; libre si la date est invalide.
 */
export function getDefaultSessionStatus(date, slot) {
  // Refuser les dates impossibles : Date peut normaliser un 31 février.
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "libre";
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return "libre";
  const day = parsed.getUTCDay();
  return slot === "midi" && (day === 2 || day === 4) ? "encadree" : "libre";
}

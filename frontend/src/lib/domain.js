import { fullName } from "./domain-format.js";
import { GRADES } from "../../../shared/climbing-grades.js";
import { MAX_SESSION_PARTICIPANTS } from "../../../shared/session-rules.js";
import { PASSPORT_STYLES } from "./ui-config.js";
import {
  getPassportColor,
  hasPassportDiscoveryMark,
  normalizePassport,
} from "../../../shared/passports.js";
export {
  formatPassportLabel,
  isLibreEligiblePassport,
  normalizePassport,
  PASSPORT_OPTIONS,
} from "../../../shared/passports.js";
import {
  REALISATION_CRITERION_WEIGHTS,
} from "./realisation-mode.js";
export { getDefaultSessionStatus as defaultSessionStatus } from "../../../shared/session-default-status.js";

export { GRADES };

// Conservé pour compatibilité avec les anciens imports/tests.
// Le coefficient moderne est calculé par getRealisationWeight afin de tenir
// compte séparément du mode (en tête / moulinette) et du critère.
export const STYLE_WEIGHTS = {
  ...REALISATION_CRITERION_WEIGHTS,
  en_tete: 1,
  moulinette: 0.85,
};

export {
  isSuccessfulLeadRealisation,
  isSuccessfulRealisation,
  getRealisationMode,
  getRealisationWeight,
} from "./realisation-mode.js";

export const MAX_PARTICIPANTS = MAX_SESSION_PARTICIPANTS;

export function sortParticipantsCurrentUserFirst(participants, currentParticipantId) {
  const currentId = String(currentParticipantId || "");
  return [...participants].sort((a, b) => {
    const aIsCurrent = String(a.id) === currentId;
    const bIsCurrent = String(b.id) === currentId;
    if (aIsCurrent !== bIsCurrent) return aIsCurrent ? -1 : 1;
    return fullName(a).localeCompare(fullName(b), "fr");
  });
}

export function formatRouteName(route) {
  const color = String(route?.couleurPrises || "").trim();
  const opener = String(route?.nomOuvreur || "").trim();
  const name = String(route?.nomVoie || "").trim();
  const label = [color, opener, name].filter(Boolean).join(" · ");
  return label || "Voie";
}

/**
 * Normalise le numéro de corde reçu de l'API ou des anciennes données.
 *
 * Les valeurs vides correspondent historiquement à la corde 0.
 * Toute valeur invalide ou hors de la plage 0 à 21 revient également à 0,
 * afin que l'affichage, le tri et le regroupement utilisent la même règle.
 */
export function normalizeRopeNumber(value) {
  const ropeNumber = Number(value);
  return Number.isInteger(ropeNumber) && ropeNumber >= 0 && ropeNumber <= 21
    ? ropeNumber
    : 0;
}

export function formatRouteForRealisation(route) {
  const rope = `Corde ${normalizeRopeNumber(route?.numeroCorde)}`;
  const color = String(route?.couleurPrises || "").trim();
  const grade = String(route?.cotationAjustee || route?.cotationReference || "nc").trim();
  const opener = String(route?.nomOuvreur || "").trim();
  const name = String(route?.nomVoie || "").trim();
  return [rope, color, grade, opener, name].filter(Boolean).join(" · ");
}

export function toLocalIso(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayIso() {
  const date = new Date();
  const day = date.getDay();

  // Si l'application est ouverte le week-end, on positionne directement
  // la vue sur le prochain lundi, car les séances sont en semaine.
  if (day === 6) date.setDate(date.getDate() + 2);
  if (day === 0) date.setDate(date.getDate() + 1);

  return toLocalIso(date);
}

export function isDiscoveryPassport(passport, passportDecouverte = false) {
  return hasPassportDiscoveryMark(passport, passportDecouverte);
}

export function getPassportStyle(participant) {
  const isCotisant = Boolean(participant?.cotisation);
  const hasFfmeLicence = Boolean(participant?.ffme);
  const borderColor = isCotisant ? "#22c55e" : "#ef4444";

  return {
    color: "inherit",
    background: "transparent",
    border: `2px ${hasFfmeLicence ? "solid" : "dashed"} ${borderColor}`,
    boxShadow: isCotisant
      ? "0 0 0 1px rgba(34,197,94,.18)"
      : "0 0 0 1px rgba(239,68,68,.18)",
  };
}

export function getPassportDotStyle(participant) {
  const passportColor = getPassportColor(participant?.passport);
  const baseStyle = PASSPORT_STYLES[passportColor] || PASSPORT_STYLES.sans;
  const hasFfmeLicence = Boolean(participant?.ffme);
  const isDiscovery = hasPassportDiscoveryMark(
    participant?.passport,
    participant?.passportDecouverte,
  );
  const showFullDot = hasFfmeLicence || isDiscovery || passportColor === "sans";

  return {
    backgroundColor: showFullDot ? baseStyle.backgroundColor : "transparent",
    backgroundImage: showFullDot
      ? "none"
      : `linear-gradient(to right, ${baseStyle.backgroundColor} 0 50%, transparent 50% 100%)`,
    color: "#000000",
  };
}

export function getPassportDotLabel(participant) {
  return hasPassportDiscoveryMark(
    participant?.passport,
    participant?.passportDecouverte,
  ) ? "D" : "";
}

export function getRouteBackgroundColor(color) {
  const normalized = String(color || "").trim().toLowerCase();
  const map = {
    bleu: "#60a5fa", bleue: "#60a5fa", blue: "#60a5fa", rouge: "#f87171", red: "#f87171",
    vert: "#4ade80", verte: "#4ade80", green: "#4ade80", jaune: "#facc15", yellow: "#facc15",
    orange: "#fb923c", violet: "#a78bfa", violette: "#a78bfa", purple: "#a78bfa", rose: "#f472b6",
    pink: "#f472b6", noir: "#94a3b8", noire: "#94a3b8", black: "#94a3b8", blanc: "#f8fafc",
    blanche: "#f8fafc", white: "#f8fafc", ocre: "#8b5a2b", ochre: "#8b5a2b", marron: "#8b5a2b", brown: "#8b5a2b",
    gris: "#cbd5e1", grise: "#cbd5e1", gray: "#cbd5e1", grey: "#cbd5e1",
  };
  return map[normalized] || "#f8fafc";
}

export function getContrastingTextColor(backgroundColor) {
  const hex = String(backgroundColor || "").trim().replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return "#0f172a";
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 160 ? "#0f172a" : "#f8fafc";
}

export function getRouteCardStyle(color) {
  const backgroundColor = getRouteBackgroundColor(color);
  const normalizedColor = normalizePassport(color);
  return {
    backgroundColor,
    color: ["blanc", "white"].includes(normalizedColor)
      ? "#0f172a"
      : getContrastingTextColor(backgroundColor),
  };
}

export function formatDateFr(dateStr) {
  const formatted = new Date(`${dateStr}T12:00:00`).toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
  });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatDateShortFr(dateStr) {
  const [year, month, day] = String(dateStr || "").slice(0, 10).split("-");
  return year && month && day ? `${day}-${month}-${year}` : String(dateStr || "");
}

export function isWeekend(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  const day = d.getDay();
  return day === 0 || day === 6;
}

export function nextBusinessDay(dateStr, delta) {
  const d = new Date(`${dateStr}T12:00:00`);
  do { d.setDate(d.getDate() + delta); } while (d.getDay() === 0 || d.getDay() === 6);
  return d.toISOString().slice(0, 10);
}

export { fullName, gradeToIndex, indexToGrade, formatPoints } from "./domain-format.js";
export {
  calculateSimpleCpr,
  calculateCprHistory,
  weightedMedian,
  calculateLeadRealisationStats,
  calculateLeadPoints,
  calculateRouteAggregates,
  calculateWallOfFameCategories,
} from "./domain-statistics.js";

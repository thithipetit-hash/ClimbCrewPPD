import { GRADES } from "../../../shared/climbing-grades.js";

export function fullName(p) {
  return p ? `${p.nom} ${p.prenom}`.trim() : "";
}

export function gradeToIndex(grade) {
  return GRADES.indexOf(grade);
}

export function indexToGrade(index) {
  const i = Math.max(0, Math.min(GRADES.length - 1, index));
  return GRADES[i];
}

export function formatPoints(value) {
  return Number(value || 0).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}

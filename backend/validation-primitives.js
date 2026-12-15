import { GRADES } from "../shared/climbing-grades.js";

export class ValidationError extends Error {
  constructor(message, fields = {}) {
    super(message);
    this.name = "ValidationError";
    this.status = 400;
    this.fields = fields;
  }
}

export function stringValue(value) {
  return String(value ?? "").trim();
}

export function requiredString(value, field, maxLength = 250) {
  const normalized = stringValue(value);
  if (!normalized) throw new ValidationError(`${field} est obligatoire.`, { [field]: "required" });
  if (normalized.length > maxLength) {
    throw new ValidationError(`${field} dépasse ${maxLength} caractères.`, { [field]: "too_long" });
  }
  return normalized;
}

export function optionalString(value, field, maxLength = 2000) {
  const normalized = stringValue(value);
  if (normalized.length > maxLength) {
    throw new ValidationError(`${field} dépasse ${maxLength} caractères.`, { [field]: "too_long" });
  }
  return normalized;
}

export function enumValue(value, field, allowed, fallback = null) {
  const normalized = stringValue(value).toLowerCase();
  if (!normalized && fallback !== null) return fallback;
  if (!allowed.includes(normalized)) {
    throw new ValidationError(
      `${field} doit être l'une des valeurs suivantes : ${allowed.join(", ")}.`,
      { [field]: "invalid_enum" },
    );
  }
  return normalized;
}

export function strictBoolean(value, field, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || String(value).toLowerCase() === "true") return true;
  if (value === 0 || value === "0" || String(value).toLowerCase() === "false") return false;
  throw new ValidationError(`${field} doit être un booléen.`, { [field]: "invalid_boolean" });
}

export function isoDate(value, field) {
  const normalized = stringValue(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw new ValidationError(`${field} doit respecter le format AAAA-MM-JJ.`, { [field]: "invalid_date" });
  }

  const date = new Date(`${normalized}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== normalized) {
    throw new ValidationError(`${field} contient une date impossible.`, { [field]: "invalid_date" });
  }
  return normalized;
}

export function ropeNumber(value) {
  const normalized = Number(value);
  if (!Number.isInteger(normalized) || normalized < 0 || normalized > 21) {
    throw new ValidationError("numeroCorde doit être un entier compris entre 0 et 21.", {
      numeroCorde: "out_of_range",
    });
  }
  return normalized;
}

export function grade(value, field, { optional = false, fallback = null } = {}) {
  const normalized = stringValue(value);
  if (!normalized && optional) return "";
  if (!normalized && fallback) return fallback;
  if (!GRADES.includes(normalized)) {
    throw new ValidationError(`${field} doit être une cotation comprise entre 4a et 7b.`, {
      [field]: "invalid_grade",
    });
  }
  return normalized;
}

export function identifier(value, field) {
  return requiredString(value, field, 250);
}

export function email(value) {
  const normalized = stringValue(value).toLowerCase();
  if (!normalized) return "";
  if (normalized.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new ValidationError("email n'est pas une adresse valide.", { email: "invalid_email" });
  }
  return normalized;
}

export function optionalAdultBirthYear(value) {
  if (value === undefined || value === null || value === "") return null;
  const year = Number(value);
  const lastAdultBirthYear = new Date().getUTCFullYear() - 18;
  if (!Number.isInteger(year) || year < 1900 || year > lastAdultBirthYear) {
    throw new ValidationError(
      `anneeNaissance doit être une année entre 1900 et ${lastAdultBirthYear} (participants majeurs).`,
      { anneeNaissance: "out_of_range" },
    );
  }
  return year;
}

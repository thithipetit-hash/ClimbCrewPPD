import { ValidationError, stringValue, requiredString, optionalString, enumValue, strictBoolean, isoDate, ropeNumber, grade, identifier, email, optionalAdultBirthYear } from "./validation-primitives.js";
import { GRADES } from "../shared/climbing-grades.js";
import { MAX_SESSION_PARTICIPANTS } from "../shared/session-rules.js";
import { PASSPORT_VALUES, resolvePassportSelection } from "../shared/passports.js";

/**
 * Validation des données reçues par l'API.
 *
 * Les fonctions retournent une copie normalisée et lèvent ValidationError
 * lorsqu'une valeur ne peut pas être acceptée sans ambiguïté.
 */

export { GRADES };
export const PASSPORTS = PASSPORT_VALUES;
export const SEXES = ["", "h", "f"];
export const SESSION_SLOTS = ["matin", "midi", "soir"];
export const SESSION_STATUSES = [
  "libre", "encadree", "passeport", "challenge", "renouvellement", "fermee",
];
export const REALISATION_MODES = ["en_tete", "moulinette"];
export const REALISATION_STYLES = [
  "a_vue", "flash", "en_tete", "moulinette", "avec_repos",
  "travaillee", "projet", "non_enchainee", "test",
];
export const ROUTE_TAGS = [
  "dalle", "devers", "diedre", "physique", "technique", "a_doigts",
  "continuite", "morphologique", "engagee",
];

export { ValidationError } from "./validation-primitives.js";

export function validateParticipantPayload(payload = {}) {
  const requestedDiscovery = strictBoolean(
    payload.passportDecouverte,
    "passportDecouverte",
    false,
  );
  const passportSelection = resolvePassportSelection(payload.passport, requestedDiscovery);

  return {
    ...payload,
    nom: requiredString(payload.nom, "nom", 120),
    prenom: requiredString(payload.prenom, "prenom", 120),
    email: email(payload.email),
    passport: enumValue(passportSelection.passport, "passport", PASSPORTS, "sans"),
    passportDecouverte: passportSelection.passportDecouverte,
    passeportFfme: strictBoolean(payload.passeportFfme, "passeportFfme"),
    sexe: enumValue(payload.sexe, "sexe", SEXES, ""),
    anneeNaissance: optionalAdultBirthYear(payload.anneeNaissance),
    cotisation: strictBoolean(payload.cotisation, "cotisation"),
    cotisationPrecedente: payload.cotisationPrecedente === undefined
      ? undefined
      : strictBoolean(payload.cotisationPrecedente, "cotisationPrecedente"),
    ffme: strictBoolean(payload.ffme, "ffme"),
    canEncadrer: strictBoolean(payload.canEncadrer, "canEncadrer"),
    canReferer: strictBoolean(payload.canReferer, "canReferer"),
    canAdmin: strictBoolean(payload.canAdmin, "canAdmin"),
  };
}

export function validateRopePayload(payload = {}) {
  return {
    ...payload,
    numeroCorde: ropeNumber(payload.numeroCorde),
    couleurCorde: optionalString(payload.couleurCorde, "couleurCorde", 80),
    actif: strictBoolean(payload.actif, "actif", true),
  };
}

export function validateRoutePayload(payload = {}, { partial = false } = {}) {
  const validated = { ...payload };

  if (!partial || payload.numeroVoieUnique !== undefined) {
    validated.numeroVoieUnique = requiredString(
      payload.numeroVoieUnique ?? payload.id,
      "numeroVoieUnique",
      250,
    );
  }
  if (!partial || payload.numeroCorde !== undefined) {
    validated.numeroCorde = ropeNumber(payload.numeroCorde);
  }
  if (!partial || payload.couleurPrises !== undefined) {
    validated.couleurPrises = requiredString(payload.couleurPrises, "couleurPrises", 80);
  }
  if (!partial || payload.cotationReference !== undefined) {
    validated.cotationReference = grade(payload.cotationReference, "cotationReference");
  }
  if (!partial || payload.cotationAjustee !== undefined) {
    validated.cotationAjustee = grade(
      payload.cotationAjustee,
      "cotationAjustee",
      { fallback: validated.cotationReference },
    );
  }
  if (!partial || payload.nomVoie !== undefined) {
    validated.nomVoie = optionalString(payload.nomVoie, "nomVoie", 250);
  }
  if (!partial || payload.nomOuvreur !== undefined) {
    validated.nomOuvreur = requiredString(payload.nomOuvreur, "nomOuvreur", 250);
  }
  if (!partial || payload.moulinetteOnly !== undefined) {
    validated.moulinetteOnly = strictBoolean(payload.moulinetteOnly, "moulinetteOnly");
  }
  if (!partial || payload.active !== undefined) {
    validated.active = strictBoolean(payload.active, "active", true);
  }
  if (!partial || payload.dateCreation !== undefined) {
    validated.dateCreation = isoDate(payload.dateCreation, "dateCreation");
  }
  if (!partial || payload.tags !== undefined) {
    if (payload.tags !== undefined && !Array.isArray(payload.tags)) {
      throw new ValidationError("tags doit être un tableau.", { tags: "invalid_array" });
    }
    const tags = [...new Set((payload.tags || []).map((tag) => stringValue(tag).toLowerCase()))];
    if (tags.some((tag) => !ROUTE_TAGS.includes(tag))) {
      throw new ValidationError("Une caractéristique de voie est invalide.", { tags: "invalid_enum" });
    }
    if (tags.length > 5) {
      throw new ValidationError("Une voie ne peut avoir que cinq caractéristiques maximum.", {
        tags: "too_many_items",
      });
    }
    validated.tags = tags;
  }

  return validated;
}

export function validateRouteRating(value) {
  const rating = Number(value);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ValidationError("La note doit être un entier compris entre 1 et 5.", {
      rating: "out_of_range",
    });
  }
  return rating;
}

export function validateSessionPayload(payload = {}, idFromPath = "") {
  const participantIds = payload.participantIds ?? [];
  if (!Array.isArray(participantIds)) {
    throw new ValidationError("participantIds doit être un tableau.", {
      participantIds: "invalid_array",
    });
  }
  const normalizedParticipantIds = [...new Set(
    participantIds.map((value) => identifier(value, "participantId")),
  )];
  if (normalizedParticipantIds.length > MAX_SESSION_PARTICIPANTS) {
    throw new ValidationError(
      `Une séance ne peut pas dépasser ${MAX_SESSION_PARTICIPANTS} participants.`,
      { participantIds: "too_many_items" },
    );
  }

  return {
    ...payload,
    id: identifier(idFromPath || payload.id, "id"),
    date: isoDate(payload.date, "date"),
    slot: enumValue(payload.slot, "slot", SESSION_SLOTS),
    status: payload.status
      ? enumValue(payload.status, "status", SESSION_STATUSES)
      : null,
    encadrantId: stringValue(payload.encadrantId) || null,
    referentId: stringValue(payload.referentId) || null,
    participantIds: normalizedParticipantIds,
  };
}

export function validateChatMessage(value, { required = true, maxLength = 2000 } = {}) {
  const normalized = optionalString(value, "message", maxLength);
  if (required && !normalized) {
    throw new ValidationError("Le message est obligatoire.", { message: "required" });
  }
  return normalized;
}

export function validateChatPinned(value) {
  return strictBoolean(value, "pinned", false);
}

export function validateChatReaction(value) {
  return requiredString(value, "reaction", 24);
}

export function validateChatPoll(payload = {}) {
  const question = requiredString(payload.question, "question", 500);
  if (!Array.isArray(payload.options)) {
    throw new ValidationError("options doit être un tableau.", { options: "invalid_array" });
  }
  const options = [...new Set(payload.options.map((value) => optionalString(value, "option", 120)).filter(Boolean))];
  if (options.length < 2 || options.length > 8) {
    throw new ValidationError("Un sondage doit contenir entre 2 et 8 réponses distinctes.", {
      options: "invalid_count",
    });
  }
  return { question, options };
}

export function validateChatPollOption(value, poll) {
  const optionId = Number(value);
  if (!Number.isInteger(optionId) || !(poll?.options || []).some((option) => Number(option.id) === optionId)) {
    throw new ValidationError("Option de sondage invalide.", { optionId: "invalid_option" });
  }
  return optionId;
}

export function validateRealisationPayload(payload = {}, { partial = false } = {}) {
  const validated = { ...payload };

  if (!partial || payload.id !== undefined) validated.id = identifier(payload.id, "id");
  if (!partial || payload.participantId !== undefined) {
    validated.participantId = identifier(payload.participantId, "participantId");
  }
  if (!partial || payload.sessionId !== undefined) {
    validated.sessionId = identifier(payload.sessionId, "sessionId");
  }
  if (!partial || payload.voieId !== undefined) {
    validated.voieId = identifier(payload.voieId, "voieId");
  }
  if (!partial || payload.dateRealisation !== undefined) {
    validated.dateRealisation = isoDate(payload.dateRealisation, "dateRealisation");
  }
  if (!partial || payload.styleRealisation !== undefined) {
    validated.styleRealisation = enumValue(
      payload.styleRealisation,
      "styleRealisation",
      REALISATION_STYLES,
    );
  }
  if (!partial || payload.commentaire !== undefined) {
    validated.commentaire = optionalString(payload.commentaire, "commentaire", 2000);
  }
  if (!partial || payload.cotationProposee !== undefined) {
    validated.cotationProposee = grade(
      payload.cotationProposee,
      "cotationProposee",
      { optional: true },
    );
  }

  // nbEssais reste une donnée legacy indépendante du mode. Les anciens
  // exports continuent d'être acceptés, mais les nouvelles écritures utilisent
  // désormais la colonne dédiée mode_realisation.
  if (!partial || payload.nbEssais !== undefined) {
    validated.nbEssais = optionalString(payload.nbEssais, "nbEssais", 50);
  }

  if (!partial || payload.modeRealisation !== undefined) {
    const legacyStyle = validated.styleRealisation || stringValue(payload.styleRealisation).toLowerCase();
    const fallbackMode = legacyStyle === "moulinette" ? "moulinette" : "en_tete";
    validated.modeRealisation = enumValue(
      payload.modeRealisation,
      "modeRealisation",
      REALISATION_MODES,
      fallbackMode,
    );
  }

  if (payload.rating !== undefined && payload.rating !== null && payload.rating !== "") {
    validated.rating = validateRouteRating(payload.rating);
  }
  if (!partial || payload.chute !== undefined) {
    validated.chute = strictBoolean(payload.chute, "chute", false);
  }
  if (!partial || payload.assureurId !== undefined) {
    validated.assureurId = optionalString(payload.assureurId, "assureurId", 100);
    if (validated.chute && !validated.assureurId) {
      throw new ValidationError("Le binôme assureur est obligatoire lorsqu’un vol est enregistré.", { assureurId: "required" });
    }
  }
  return validated;
}

export function validateLegacyImportPayload(inputPayload = {}) {
  const payload = inputPayload?.data || inputPayload;
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.participants)) {
    throw new ValidationError(
      "Fichier legacy invalide : le tableau participants est obligatoire.",
      { participants: "required_array" },
    );
  }

  return {
    ...payload,
    participants: payload.participants.map(validateParticipantPayload),
    ropes: (payload.ropes || []).map(validateRopePayload),
    routes: (payload.routes || []).map((route) => validateRoutePayload({
      ...route,
      numeroVoieUnique: route.numeroVoieUnique || route.id,
      numeroCorde: route.numeroCorde === "" || route.numeroCorde == null ? 0 : route.numeroCorde,
      cotationReference: route.cotationReference || "5c",
      cotationAjustee: route.cotationAjustee || route.cotationReference || "5c",
      couleurPrises: route.couleurPrises || "Blanc",
      nomOuvreur: route.nomOuvreur || "Inconnu",
      dateCreation: route.dateCreation || new Date().toISOString().slice(0, 10),
    })),
    sessions: (payload.sessions || []).map((session) => validateSessionPayload(session)),
    realisations: (payload.realisations || []).map((realisation, index) => validateRealisationPayload({
      ...realisation,
      id: realisation.id || `real-import-${index + 1}`,
      styleRealisation: realisation.styleRealisation || "test",
      dateRealisation: realisation.dateRealisation || new Date().toISOString().slice(0, 10),
      modeRealisation: realisation.modeRealisation
        || (realisation.styleRealisation === "moulinette" ? "moulinette" : "en_tete"),
    })),
  };
}

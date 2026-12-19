import { getDefaultSessionStatus } from "../../shared/session-default-status.js";
import { isSessionManager, MAX_SESSION_PARTICIPANTS } from "../../shared/session-rules.js";

export function normalizedId(value) {
  return value === null || value === undefined || value === "" ? null : String(value);
}

export function normalizedSessionDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? "").slice(0, 10);
}

export function assertSessionCapacity(participantIds) {
  const uniqueParticipantIds = [...new Set((participantIds || [])
    .filter((value) => value !== null && value !== undefined && value !== "")
    .map(String))];
  if (uniqueParticipantIds.length > MAX_SESSION_PARTICIPANTS) {
    const error = new Error(`Une séance ne peut pas dépasser ${MAX_SESSION_PARTICIPANTS} participants.`);
    error.status = 409;
    throw error;
  }
  return uniqueParticipantIds;
}


export function symmetricDifference(left, right) {
  const changed = [];
  for (const value of left) if (!right.has(value)) changed.push(value);
  for (const value of right) if (!left.has(value)) changed.push(value);
  return changed;
}

export function canMutateSessionParticipant({
  targetParticipantId,
  actorParticipantId,
  isAdmin = false,
  canManageSession = false,
}) {
  const targetId = normalizedId(targetParticipantId);
  const actorId = normalizedId(actorParticipantId);
  return isAdmin || canManageSession || (Boolean(actorId) && targetId === actorId);
}

/**
 * Politique d'autorisation indépendante de PostgreSQL, afin d'être testable.
 *
 * - encadrant ou référent : peut changer le type de séance et sélectionner un responsable qualifié ;
 * - séance libre : le responsable sélectionné doit être référent ;
 * - séance encadrée : le responsable sélectionné doit être encadrant ;
 * - administrateur : peut gérer les données de séance, mais un changement de type reste réservé à un encadrant/référent ;
 * - tout utilisateur peut inscrire ou désinscrire uniquement son propre participant ;
 * - les encadrants ou référents peuvent gérer les inscriptions des autres participants ;
 * - une séance fermée refuse toute nouvelle inscription non administrateur.
 */
export function evaluateSessionMutation({
  existingSession,
  requestedSession,
  previousParticipantIds = [],
  actorParticipantId,
  isAdmin = false,
  canEncadrer = false,
  canReferer = false,
}) {
  const previous = new Set(previousParticipantIds.map(String));
  const requested = new Set((requestedSession.participantIds || []).map(String));
  const actorId = normalizedId(actorParticipantId);
  const canManageSession = isSessionManager({ canEncadrer, canReferer });

  if (!existingSession) {
    const requestedStatus = requestedSession.status || getDefaultSessionStatus(
      requestedSession.date,
      requestedSession.slot,
    );

    if (!isAdmin && !canManageSession) {
      return {
        allowed: false,
        status: 403,
        error: "Seuls les encadrants ou référents peuvent créer et paramétrer une séance.",
      };
    }

    if (isAdmin) {
      return {
        allowed: true,
        canCreate: true,
        canManageAll: true,
        canManageRoles: true,
        canChangeStatus: true,
        statusChanged: true,
      };
    }

    if (!actorId) {
      return {
        allowed: false,
        status: 403,
        error: "Le compte doit être associé à un grimpeur pour créer une séance.",
      };
    }

    const participantJoins = [...requested];
    const actorJoins = requested.has(actorId);
    if (participantJoins.length > 0 && requestedStatus === "fermee") {
      return {
        allowed: false,
        status: 409,
        error: "Cette séance est fermée : aucune nouvelle inscription n’est autorisée.",
      };
    }

    return {
      allowed: true,
      canCreate: true,
      canManageAll: false,
      canManageRoles: true,
      canChangeStatus: true,
      statusChanged: true,
      encadrantChanged: Boolean(normalizedId(requestedSession.encadrantId)),
      referentChanged: Boolean(normalizedId(requestedSession.referentId)),
      actorJoins,
      actorLeaves: false,
    };
  }

  const requestedStatus = requestedSession.status || existingSession.status;
  const statusChanged = requestedStatus !== existingSession.status;

  if (statusChanged && !canManageSession) {
    return {
      allowed: false,
      status: 403,
      error: "Seuls les encadrants ou référents peuvent changer le type d’une séance.",
    };
  }

  if (isAdmin) {
    return {
      allowed: true,
      canManageAll: true,
      canManageRoles: true,
      canChangeStatus: canManageSession,
      statusChanged,
    };
  }

  if (!actorId) {
    return {
      allowed: false,
      status: 403,
      error: "Le compte doit être associé à un grimpeur pour modifier une inscription.",
    };
  }

  const existingEncadrantId = normalizedId(existingSession.encadrant_id ?? existingSession.encadrantId);
  const requestedEncadrantId = normalizedId(requestedSession.encadrantId);
  const encadrantChanged = existingEncadrantId !== requestedEncadrantId;
  const existingReferentId = normalizedId(existingSession.referent_id ?? existingSession.referentId);
  const requestedReferentId = normalizedId(requestedSession.referentId);
  const referentChanged = existingReferentId !== requestedReferentId;

  if (
    normalizedSessionDate(requestedSession.date) !== normalizedSessionDate(existingSession.date)
    || requestedSession.slot !== existingSession.slot
  ) {
    return {
      allowed: false,
      status: 403,
      error: "La date et le créneau d’une séance ne peuvent pas être modifiés depuis le planning.",
    };
  }

  if ((encadrantChanged || referentChanged) && !canManageSession) {
    return {
      allowed: false,
      status: 403,
      error: "Seuls les encadrants ou référents peuvent modifier le rôle de séance.",
    };
  }

  const participantChanges = symmetricDifference(previous, requested);
  const participantJoins = [...requested].filter((participantId) => !previous.has(participantId));
  const participantLeaves = [...previous].filter((participantId) => !requested.has(participantId));
  const actorJoins = requested.has(actorId) && !previous.has(actorId);
  const actorLeaves = previous.has(actorId) && !requested.has(actorId);
  if (
    !canManageSession
    && (
      participantJoins.some((participantId) => participantId !== actorId)
      || participantLeaves.some((participantId) => participantId !== actorId)
    )
  ) {
    return {
      allowed: false,
      status: 403,
      error: "Vous ne pouvez modifier que votre propre inscription.",
    };
  }
  if (participantJoins.length > 0 && requestedStatus === "fermee") {
    return {
      allowed: false,
      status: 409,
      error: "Cette séance est fermée : aucune nouvelle inscription n’est autorisée.",
    };
  }

  return {
    allowed: true,
    canManageAll: false,
    canManageRoles: canManageSession,
    canChangeStatus: canManageSession,
    statusChanged,
    encadrantChanged,
    referentChanged,
    participantChanges,
    participantJoins,
    participantLeaves,
    actorJoins,
    actorLeaves,
  };
}

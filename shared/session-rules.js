export const MAX_SESSION_PARTICIPANTS = 18;

function normalizeSessionPersonId(value) {
  return value === null || value === undefined || value === "" ? null : String(value);
}

export function isSessionManager(participant = null) {
  return Boolean(participant?.canEncadrer || participant?.canReferer);
}

export function getSessionSupervisorRole(status) {
  const normalizedStatus = String(status || "").trim().toLowerCase();
  if (normalizedStatus === "libre") return "referent";
  if (normalizedStatus === "encadree") return "encadrant";
  return null;
}

export function isQualifiedSessionSupervisor(participant, status) {
  const role = getSessionSupervisorRole(status);
  if (role === "referent") return Boolean(participant?.canReferer);
  if (role === "encadrant") return Boolean(participant?.canEncadrer);
  return false;
}

export function normalizeSessionRoles(session) {
  const role = getSessionSupervisorRole(session?.status);
  return {
    ...session,
    encadrantId: role === "encadrant"
      ? normalizeSessionPersonId(session?.encadrantId ?? session?.encadrant_id)
      : null,
    referentId: role === "referent"
      ? normalizeSessionPersonId(session?.referentId ?? session?.referent_id)
      : null,
  };
}

function normalizedParticipantIds(session) {
  if (!Array.isArray(session?.participantIds)) return [];
  return session.participantIds.map(normalizeSessionPersonId).filter(Boolean);
}

// Les inscriptions explicites du planning excluent les rôles ajoutés à l’effectif.
export function getSessionParticipantIds(session) {
  return [...new Set(normalizedParticipantIds(session))];
}

/**
 * Effectif réel, inscriptions dans leur ordre d'origine puis responsable désigné
 * par le statut de la séance; un identifiant ne compte qu'une fois.
 * @param {{status?: string, participantIds?: (string | number | null)[], encadrantId?: string | number | null, encadrant_id?: string | number | null, referentId?: string | number | null, referent_id?: string | number | null} | null} session
 * @returns {string[]}
 */
export function getSessionAttendanceIds(session) {
  const participantIds = normalizedParticipantIds(session);
  const role = getSessionSupervisorRole(session?.status);
  const supervisorId = role === "encadrant"
    ? normalizeSessionPersonId(session?.encadrantId ?? session?.encadrant_id)
    : role === "referent"
      ? normalizeSessionPersonId(session?.referentId ?? session?.referent_id)
      : null;

  return [...new Set([...participantIds, supervisorId].filter(Boolean))];
}

import { getSessionSupervisorRole } from "../../shared/session-rules.js";
import { isLibreEligiblePassport } from "../../shared/passports.js";
import { normalizedId, normalizedSessionDate, assertSessionCapacity } from "./session-mutation-policy.js";

export function sessionAuditSnapshot(session, participantIds = []) {
  if (!session) return null;
  return {
    id: String(session.id),
    date: normalizedSessionDate(session.date),
    slot: session.slot,
    status: session.status,
    encadrantId: normalizedId(session.encadrant_id ?? session.encadrantId),
    referentId: normalizedId(session.referent_id ?? session.referentId),
    participantIds: [...new Set((participantIds || []).filter(Boolean).map(String))].sort(),
  };
}

export function sessionAuditChanges(before, after) {
  if (!before) return ["creation"];
  const changes = [];
  if (before.date !== after.date) changes.push("date");
  if (before.slot !== after.slot) changes.push("creneau");
  if (before.status !== after.status) changes.push("statut");
  if (before.encadrantId !== after.encadrantId) changes.push("encadrant");
  if (before.referentId !== after.referentId) changes.push("referent");
  if (JSON.stringify(before.participantIds) !== JSON.stringify(after.participantIds)) changes.push("participants");
  return changes;
}

export async function writePlanningAuditLog(client, req, eventType, details) {
  await client.query(
    `insert into access_logs (user_id, event_type, success, ip_address, user_agent, details)
     values ($1,$2,true,$3,$4,$5::jsonb)`,
    [
      req.auth?.user?.id || null,
      eventType,
      req.ip || null,
      req.headers?.["user-agent"] || null,
      JSON.stringify(details || {}),
    ],
  );
}

export async function assertSessionSupervisorEligibility(client, session) {
  const role = getSessionSupervisorRole(session?.status);
  const participantId = role === "encadrant"
    ? normalizedId(session?.encadrantId)
    : role === "referent"
      ? normalizedId(session?.referentId)
      : null;

  if (!participantId) return;

  const column = role === "encadrant" ? "can_encadrer" : "can_referer";
  const result = await client.query(
    `select id from participants where id = $1 and ${column} = true limit 1`,
    [participantId],
  );
  if (!result.rowCount) {
    const label = role === "encadrant" ? "encadrant" : "référent";
    const error = new Error(`Le grimpeur sélectionné n’est pas habilité comme ${label}.`);
    error.status = 400;
    throw error;
  }
}

export async function loadActorPrivileges(client, participantId) {
  const id = Number(participantId);
  if (!Number.isInteger(id) || id <= 0) return { canEncadrer: false, canReferer: false };

  const result = await client.query(
    `select can_encadrer, can_referer from participants where id = $1 limit 1`,
    [id],
  );
  return {
    canEncadrer: Boolean(result.rows[0]?.can_encadrer),
    canReferer: Boolean(result.rows[0]?.can_referer),
  };
}

export async function assertLibreEligibility(client, participantId) {
  const result = await client.query(
    `select passport from participants where id = $1 limit 1`,
    [participantId],
  );
  if (!result.rowCount || !isLibreEligiblePassport(result.rows[0]?.passport)) {
    const error = new Error(
      "Une séance libre est réservée aux passeports Jaune, Orange, Vert ou Bleu pour toute nouvelle inscription.",
    );
    error.status = 400;
    throw error;
  }
}

export async function registerParticipantForSession(client, {
  sessionId,
  participantId,
  session = null,
  participantIds = null,
  allowClosed = false,
} = {}) {
  const actorId = normalizedId(participantId);
  if (!actorId) {
    const error = new Error("Le compte doit être associé à un grimpeur pour s’inscrire.");
    error.status = 403;
    throw error;
  }

  const resolvedSession = session || (await client.query(
    `select id, status, encadrant_id, referent_id from sessions where id = $1 for update`,
    [sessionId],
  )).rows[0];
  if (!resolvedSession) {
    const error = new Error("Séance introuvable.");
    error.status = 404;
    throw error;
  }

  const listedParticipants = participantIds === null
    ? (await client.query(
      `select participant_id from session_participants where session_id = $1`,
      [resolvedSession.id],
    )).rows.map((row) => String(row.participant_id))
    : participantIds.map(String);

  const registeredParticipantIds = [...new Set(listedParticipants.map(String))];
  if (registeredParticipantIds.includes(actorId)) {
    return { registered: false, session: resolvedSession };
  }
  if (resolvedSession.status === "fermee" && !allowClosed) {
    const error = new Error("Cette séance est fermée : aucune nouvelle inscription n’est autorisée.");
    error.status = 409;
    throw error;
  }

  assertSessionCapacity([...registeredParticipantIds, actorId], resolvedSession);
  if (resolvedSession.status === "libre") {
    await assertLibreEligibility(client, actorId);
  }

  const registration = await client.query(
    `insert into session_participants (session_id, participant_id, created_at)
     values ($1, $2, clock_timestamp())
     on conflict (session_id, participant_id) do nothing
     returning session_id`,
    [resolvedSession.id, actorId],
  );
  return { registered: registration.rowCount > 0, session: resolvedSession };
}

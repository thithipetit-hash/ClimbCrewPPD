import { realisationVisibilitySql } from "./participant-resource-privacy.js";

function normalizedParticipantId(value) {
  return String(value || "").trim();
}

async function readRealisationKudoState(db, realisationId, participantId = "", isAdmin = false) {
  const result = await db.query(
    `select count(*)::integer as "kudosCount",
            coalesce(
              array_agg(k.participant_id::text order by k.created_at asc, k.participant_id asc)
                filter (where $2::boolean = true or k.participant_id::text = $3::text or coalesce(donor.profile_public, false) = true),
              array[]::text[]
            ) as "participantIds"
     from realisation_kudos k
     join participants donor on donor.id = k.participant_id
     where k.realisation_id = $1`,
    [realisationId, Boolean(isAdmin), participantId],
  );
  const participantIds = (result.rows[0]?.participantIds || []).map(String);
  const currentParticipantId = normalizedParticipantId(participantId);
  return {
    kudosCount: Number(result.rows[0]?.kudosCount || 0),
    kudosParticipantIds: participantIds,
    kudosByMe: currentParticipantId ? participantIds.includes(currentParticipantId) : false,
  };
}

async function readVisibleRealisation(db, { realisationId, participantId, isAdmin }) {
  return db.query(
    `select r.participant_id
     from realisations r
     left join participants p on p.id::text = r.participant_id::text
     where r.id = $1
       and ${realisationVisibilitySql({
         realisationAlias: "r",
         participantAlias: "p",
         isAdminParameter: "$2",
         participantIdParameter: "$3",
       })}
     limit 1`,
    [realisationId, Boolean(isAdmin), participantId],
  );
}

export async function addRealisationKudo(db, { realisationId, participantId, isAdmin = false }) {
  const donorId = normalizedParticipantId(participantId);
  if (!donorId) {
    const error = new Error("Compte non relié à un grimpeur");
    error.status = 403;
    throw error;
  }

  const realisation = await readVisibleRealisation(db, {
    realisationId,
    participantId: donorId,
    isAdmin,
  });
  if (!realisation.rowCount) {
    const error = new Error("Réalisation introuvable");
    error.status = 404;
    throw error;
  }
  if (String(realisation.rows[0].participant_id) === donorId) {
    const error = new Error("Vous ne pouvez pas donner un Kudo à votre propre réalisation.");
    error.status = 409;
    throw error;
  }

  await db.query(
    `insert into realisation_kudos (realisation_id, participant_id)
     values ($1, $2)
     on conflict (realisation_id, participant_id) do nothing`,
    [realisationId, donorId],
  );
  return readRealisationKudoState(db, realisationId, donorId, isAdmin);
}
export async function removeRealisationKudo(db, { realisationId, participantId, isAdmin = false }) {
  const donorId = normalizedParticipantId(participantId);
  if (!donorId) {
    const error = new Error("Compte non relié à un grimpeur");
    error.status = 403;
    throw error;
  }

  const realisation = await readVisibleRealisation(db, {
    realisationId,
    participantId: donorId,
    isAdmin,
  });
  if (!realisation.rowCount) {
    const error = new Error("Réalisation introuvable");
    error.status = 404;
    throw error;
  }

  await db.query(
    "delete from realisation_kudos where realisation_id = $1 and participant_id = $2",
    [realisationId, donorId],
  );
  return readRealisationKudoState(db, realisationId, donorId, isAdmin);
}

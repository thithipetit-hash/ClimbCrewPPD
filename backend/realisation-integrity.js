import { isSuccessfulRealisation, getRealisationMode } from "../shared/realisation-mode.js";

export class RealisationIntegrityError extends Error {
  constructor(message, field, status = 400) {
    super(message);
    this.name = "RealisationIntegrityError";
    this.status = status;
    this.fields = field ? { [field]: "invalid_relation" } : undefined;
  }
}

export async function assertRealisationIntegrity({ pool, realisation, participantId }) {
  const ownerId = String(participantId || "");
  if (!ownerId) throw new RealisationIntegrityError("Compte non relié à un grimpeur", "participantId", 403);

  const routeResult = await pool.query(
    "select id, moulinette_only from routes where id = $1 limit 1",
    [realisation.voieId],
  );
  if (routeResult.rowCount === 0) {
    throw new RealisationIntegrityError("La voie sélectionnée n'existe pas.", "voieId");
  }

  if (realisation.chute && isSuccessfulRealisation(realisation)) {
    throw new RealisationIntegrityError("Une réalisation enchaînée ne peut pas comporter de chute. Modifiez le critère ou le vol.", "styleRealisation");
  }
  if (routeResult.rows[0].moulinette_only && getRealisationMode(realisation) === "en_tete" && realisation.modeRealisation) {
    throw new RealisationIntegrityError("Cette voie est réservée à la moulinette.", "modeRealisation");
  }

  // participant_id est historique : certaines bases l'ont encore en text,
  // les bases migrées l'ont en bigint. Comparer sa représentation textuelle
  // maintient la validation compatible pendant toute la phase de migration.
  const sessionResult = await pool.query(
    `
      select s.date
      from sessions s
      where s.id = $1
        and (
          exists (
            select 1 from session_participants sp
            where sp.session_id = s.id and sp.participant_id::text = $2
          )
          or (s.status = 'encadree' and s.encadrant_id::text = $2)
          or (s.status = 'libre' and s.referent_id::text = $2)
        )
      limit 1
    `,
    [realisation.sessionId, ownerId],
  );
  if (sessionResult.rowCount === 0) {
    throw new RealisationIntegrityError(
      "Le grimpeur doit être inscrit à la séance sélectionnée.",
      "sessionId",
    );
  }

  const session = sessionResult.rows[0];
  if (String(realisation.dateRealisation).slice(0, 10) !== String(session.date).slice(0, 10)) {
    throw new RealisationIntegrityError(
      "La date de réalisation doit correspondre à la date de la séance.",
      "dateRealisation",
    );
  }

  const assureurId = String(realisation.assureurId || "");
  if (!realisation.chute && !assureurId) return;
  if (!assureurId) {
    throw new RealisationIntegrityError("Le binôme assureur est obligatoire lorsqu’un vol est enregistré.", "assureurId");
  }
  if (assureurId === ownerId) {
    throw new RealisationIntegrityError("Le grimpeur ne peut pas être son propre assureur.", "assureurId");
  }

  const belayerResult = await pool.query(
    `
      select 1
      from sessions s
      join participants p on p.id::text = $2
      where s.id = $1
        and (
          exists (
            select 1 from session_participants sp
            where sp.session_id = s.id and sp.participant_id::text = $2
          )
          or (s.status = 'encadree' and s.encadrant_id::text = $2)
          or (s.status = 'libre' and s.referent_id::text = $2)
        )
      limit 1
    `,
    [realisation.sessionId, assureurId],
  );
  if (belayerResult.rowCount === 0) {
    throw new RealisationIntegrityError(
      "L’assureur doit être un participant inscrit à la même séance.",
      "assureurId",
    );
  }
}

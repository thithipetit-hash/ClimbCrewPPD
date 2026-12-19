import { normalizeVideoUrls, assertVideoUrlsBelongToRoute, rowToIntegrityCandidate } from "./realisation-input-helpers.js";
import { validateRealisationPayload } from "./validation.js";
import { assertRealisationIntegrity } from "./realisation-integrity.js";
import { buildRealisationChatMessage } from "./realisation-chat-message.js";
import { withTransaction } from "./admin-users/database.js";

const REALISATION_RESPONSE_COLUMNS = `
  id,
  participant_id as "participantId",
  session_id as "sessionId",
  voie_id as "voieId",
  date_realisation as "dateRealisation",
  style_realisation as "styleRealisation",
  commentaire,
  cotation_proposee as "cotationProposee",
  nb_essais as "nbEssais",
  mode_realisation as "modeRealisation",
  rating,
  chute,
  assureur_id as "assureurId",
  video_urls as "videoUrls"
`;

export function installRealisationCrudRoutes(app, { requireAuth, pool }) {
  app.post("/realisations", requireAuth, async (req, res) => {
    let client;
    try {
      const isAdmin = req.auth?.user?.role === "admin";
      const participantId = isAdmin
        ? (req.body?.participantId || req.auth?.user?.participantId)
        : req.auth?.user?.participantId;
      if (!participantId) return res.status(403).json({ error: "Choisissez un grimpeur pour cette réalisation." });
      const { offlineAccountId, ...payload } = req.body || {};
      const offlineReplay = offlineAccountId !== undefined;
      if (offlineReplay && (String(offlineAccountId) !== String(req.auth?.user?.id) || String(payload.participantId) !== String(participantId))) {
        return res.status(403).json({ error: "Compte de synchronisation différent." });
      }
      if (offlineReplay) {
        if (!/^realisation-offline-[0-9a-f-]{36}$/i.test(String(payload.id || ""))) {
          return res.status(400).json({ error: "Identifiant de synchronisation invalide." });
        }
        client = await pool.connect();
        await client.query("begin isolation level serializable");
        const existing = await client.query(
          `select ${REALISATION_RESPONSE_COLUMNS} from realisations where id = $1`,
          [payload.id],
        );
        if (existing.rowCount) {
          await client.query("rollback");
          if (String(existing.rows[0].participantId) !== String(participantId)) {
            return res.status(409).json({ error: "Identifiant déjà utilisé." });
          }
          return res.json(existing.rows[0]);
        }
      }

      const realisation = validateRealisationPayload({
        ...payload,
        participantId: String(participantId),
      });
      realisation.participantId = String(participantId);
      realisation.videoUrls = normalizeVideoUrls(req.body?.videoUrls) || [];
      if (!client) {
        client = await pool.connect();
        await client.query("begin isolation level serializable");
      }
      await assertRealisationIntegrity({ pool: client, realisation, participantId });
      await assertVideoUrlsBelongToRoute(client, realisation.voieId, realisation.videoUrls);

      const insertResult = await client.query(
        `insert into realisations (
          id, participant_id, session_id, voie_id, date_realisation, style_realisation,
          commentaire, cotation_proposee, nb_essais, mode_realisation, rating, chute, assureur_id, video_urls
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
        returning ${REALISATION_RESPONSE_COLUMNS}`,
        [
          realisation.id, realisation.participantId, realisation.sessionId, realisation.voieId,
          realisation.dateRealisation, realisation.styleRealisation, realisation.commentaire || "",
          realisation.cotationProposee || "", realisation.nbEssais || "", realisation.modeRealisation,
          realisation.rating ?? null, Boolean(realisation.chute), realisation.assureurId || null,
          JSON.stringify(realisation.videoUrls),
        ],
      );
      await client.query("commit");
      client.release();
      client = null;
      try {
        const info = await pool.query(
          `select p.prenom, p.nom, r.nom_voie, r.numero_corde, r.couleur_prises, r.nom_ouvreur, r.cotation_reference, r.cotation_ajustee
           from participants p cross join routes r
           where p.id = $1 and r.id = $2 limit 1`,
          [participantId, realisation.voieId],
        );
        const row = info.rows[0] || {};
        const who = [row.prenom, row.nom].filter(Boolean).join(" ") || "Un grimpeur";
        const routeParts = [
          row.numero_corde ? `corde ${row.numero_corde}` : "",
          row.couleur_prises ? String(row.couleur_prises).trim() : "",
          row.nom_ouvreur ? `ouverte par ${row.nom_ouvreur}` : "",
        ].filter(Boolean);
        const route = row.nom_voie
          ? `« ${String(row.nom_voie).trim()} »`
          : (routeParts.length ? routeParts.join(" · ") : "une voie");
        const grade = realisation.cotationProposee || row.cotation_ajustee || row.cotation_reference || "cotation non renseignée";
        const message = buildRealisationChatMessage({
          who,
          route,
          grade,
          modeRealisation: realisation.modeRealisation,
          styleRealisation: realisation.styleRealisation,
        });
        await pool.query(
          `insert into chat_messages (participant_id, message, kind, event_type, event_ref)
           values ($1,$2,'system','realisation',$3)`,
          [participantId, message, realisation.id],
        );
      } catch (chatError) {
        console.error("realisation chat event error:", chatError);
      }
      res.json(offlineReplay ? insertResult.rows[0] : realisation);
    } catch (error) {
      if (client) await client.query("rollback").catch(() => {});
      if (error.code === "40001" || error.code === "40P01") {
        return res.status(409).json({ error: "Modification concurrente. Réessayez." });
      }
      res.status(error.status || 500).json({
        error: error.message || String(error),
        fields: error.fields || undefined,
      });
    } finally {
      client?.release();
    }
  });

  app.put("/realisations/:id", requireAuth, async (req, res) => {
    try {
      const participantId = req.auth?.user?.participantId;
      const isAdmin = req.auth?.user?.role === "admin";
      if (!isAdmin && !participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });
      const patch = validateRealisationPayload(req.body || {}, { partial: true });
      delete patch.participantId;

      const videoUrlsForUpdate = await withTransaction(pool, async (client) => {
        const currentResult = await client.query(
          `select participant_id, session_id, voie_id, date_realisation, style_realisation, mode_realisation, chute, assureur_id, video_urls
           from realisations
           where id = $1 and ($2::boolean or participant_id::text = $3)
           limit 1 for update`,
          [req.params.id, isAdmin, String(participantId || "")],
        );
        if (currentResult.rowCount === 0) {
          const error = new Error("Cette réalisation ne vous appartient pas");
          error.status = 403;
          throw error;
        }

        const current = currentResult.rows[0];
        const ownerParticipantId = String(current.participant_id);
        const candidate = rowToIntegrityCandidate(current, patch, ownerParticipantId);
        await assertRealisationIntegrity({ pool: client, realisation: candidate, participantId: ownerParticipantId });

        let nextVideoUrls = null;
        if (req.body?.videoUrls !== undefined) {
          nextVideoUrls = normalizeVideoUrls(req.body.videoUrls);
          await assertVideoUrlsBelongToRoute(client, candidate.voieId, nextVideoUrls);
        } else if (patch.voieId !== undefined && String(patch.voieId) !== String(current.voie_id)) {
          nextVideoUrls = [];
        }

        const result = await client.query(
          `update realisations
           set session_id = coalesce($2, session_id),
               voie_id = coalesce($3, voie_id),
               date_realisation = coalesce($4, date_realisation),
               style_realisation = coalesce($5, style_realisation),
               commentaire = coalesce($6, commentaire),
               cotation_proposee = coalesce($7, cotation_proposee),
               nb_essais = coalesce($8, nb_essais),
               mode_realisation = coalesce($9, mode_realisation),
               rating = coalesce($10, rating),
               chute = coalesce($11, chute),
               assureur_id = case when $11 = false then null else coalesce($12, assureur_id) end,
               video_urls = case when $13::jsonb is null then video_urls else $13::jsonb end,
               updated_at = now()
           where id = $1 and participant_id = $14`,
          [
            req.params.id, patch.sessionId ?? null, patch.voieId ?? null, patch.dateRealisation ?? null,
            patch.styleRealisation ?? null, patch.commentaire ?? null, patch.cotationProposee ?? null,
            patch.nbEssais ?? null, patch.modeRealisation ?? null, patch.rating ?? null, patch.chute ?? null,
            patch.assureurId ?? null, nextVideoUrls === null ? null : JSON.stringify(nextVideoUrls),
            ownerParticipantId,
          ],
        );
        if (result.rowCount === 0) {
          const error = new Error("Cette réalisation ne vous appartient pas");
          error.status = 403;
          throw error;
        }
        return nextVideoUrls;
      }, { isolationLevel: "serializable" });
      res.json({ ok: true, videoUrls: videoUrlsForUpdate });
    } catch (error) {
      if (error.code === "40001" || error.code === "40P01") {
        return res.status(409).json({ error: "Modification concurrente. Réessayez." });
      }
      res.status(error.status || 500).json({
        error: error.message || String(error),
        fields: error.fields || undefined,
      });
    }
  });

  app.delete("/realisations/me", requireAuth, async (req, res) => {
    const participantId = req.auth?.user?.participantId;
    if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });
    try {
      const affected = await withTransaction(pool, async (client) => {
        await client.query(
          `delete from route_video_upload_chunks where participant_id = $1`,
          [String(participantId)],
        );
        await client.query(
          `delete from route_videos
           where source_realisation_id in (
             select id from realisations where participant_id = $1
           )`,
          [String(participantId)],
        );
        const result = await client.query(
          `delete from realisations where participant_id = $1`,
          [String(participantId)],
        );
        return result.rowCount;
      });
      return res.json({ ok: true, affected });
    } catch (error) {
      return res.status(error.status || 500).json({
        error: error.message || "Reset des réalisations impossible.",
      });
    }
  });

  app.delete("/realisations/:id", requireAuth, async (req, res) => {
    try {
      const participantId = req.auth?.user?.participantId;
      const isAdmin = req.auth?.user?.role === "admin";
      if (!isAdmin && !participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });
      const result = await pool.query(
        `delete from realisations where id = $1 and ($2::boolean or participant_id::text = $3)`,
        [req.params.id, isAdmin, String(participantId || "")],
      );
      if (result.rowCount === 0) return res.status(403).json({ error: "Cette réalisation ne vous appartient pas" });
      res.json({ ok: true });
    } catch (error) {
      res.status(error.status || 500).json({
        error: error.message || String(error),
        fields: error.fields || undefined,
      });
    }
  });
}

import crypto from "node:crypto";
import express from "express";
import { validateRealisationPayload } from "./validation.js";
import { assertRealisationIntegrity } from "./realisation-integrity.js";
import { buildRealisationChatMessage } from "./realisation-chat-message.js";
import { importTheCragRealisations } from "./thecrag-import-service.js";
import {
  LOCAL_VIDEO_MAX_BYTES,
  LOCAL_VIDEO_TYPES,
  VIDEO_UPLOAD_CHUNK_MAX_BYTES,
  VIDEO_UPLOAD_ID_PATTERN,
  assertVideoChunkBody,
  assertVideoContent,
  cleanupExpiredVideoChunks,
  decodeVideoFileName,
  readVideoChunkRequest,
  validateStoredVideoChunks,
} from "./video-upload-policy.js";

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

function normalizeVideoUrls(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    const error = new Error("videoUrls doit être un tableau.");
    error.status = 400;
    throw error;
  }
  const urls = [...new Set(value.map((item) => String(item || "").trim()).filter(Boolean))];
  if (urls.length > 3) {
    const error = new Error("Trois vidéos maximum peuvent être associées à une réalisation.");
    error.status = 400;
    throw error;
  }
  if (urls.some((url) => url.length > 2000)) {
    const error = new Error("Une URL vidéo est trop longue.");
    error.status = 400;
    throw error;
  }
  return urls;
}

async function assertVideoUrlsBelongToRoute(pool, voieId, videoUrls) {
  if (!videoUrls?.length) return;
  const result = await pool.query(
    "select video_urls from routes where id = $1 limit 1",
    [voieId],
  );
  if (result.rowCount === 0) {
    const error = new Error("Voie introuvable");
    error.status = 400;
    throw error;
  }
  const allowed = new Set(Array.isArray(result.rows[0].video_urls) ? result.rows[0].video_urls.map(String) : []);
  const invalid = videoUrls.find((url) => !allowed.has(url));
  if (invalid) {
    const error = new Error("La vidéo sélectionnée n’appartient pas à cette voie.");
    error.status = 400;
    throw error;
  }
}

function rowToIntegrityCandidate(row, patch, participantId) {
  const chute = patch.chute ?? Boolean(row.chute);
  return {
    participantId: String(participantId),
    styleRealisation: patch.styleRealisation ?? row.style_realisation,
    modeRealisation: patch.modeRealisation ?? row.mode_realisation,
    sessionId: patch.sessionId ?? row.session_id,
    voieId: patch.voieId ?? row.voie_id,
    dateRealisation: patch.dateRealisation ?? row.date_realisation,
    chute,
    assureurId: chute ? (patch.assureurId ?? row.assureur_id ?? "") : "",
  };
}

async function persistRealisationVideo({
  client,
  participantId,
  realisationId,
  content,
  mimeType,
  fileName,
  authUserId,
  ipAddress,
  userAgent,
}) {
  assertVideoContent(content, mimeType);
  const realisationResult = await client.query(
    `
      select voie_id, video_urls
      from realisations
      where id = $1 and participant_id = $2
      for update
    `,
    [realisationId, participantId],
  );
  if (!realisationResult.rowCount) {
    const error = new Error("Cette réalisation ne vous appartient pas");
    error.status = 403;
    throw error;
  }

  const realisation = realisationResult.rows[0];
  const currentRealisationUrls = Array.isArray(realisation.video_urls)
    ? realisation.video_urls.map(String)
    : [];
  if (currentRealisationUrls.length >= 3) {
    const error = new Error("Trois vidéos maximum peuvent être associées à une réalisation.");
    error.status = 400;
    throw error;
  }

  // Une vidéo personnelle de réalisation ne consomme pas la capacité des
  // vidéos partagées de la voie. La voie est verrouillée uniquement pour
  // vérifier qu'elle existe et retourner sa liste partagée inchangée.
  const routeResult = await client.query(
    `select video_urls from routes where id = $1 for update`,
    [realisation.voie_id],
  );
  if (!routeResult.rowCount) {
    const error = new Error("Voie introuvable");
    error.status = 404;
    throw error;
  }
  const currentRouteUrls = Array.isArray(routeResult.rows[0].video_urls)
    ? routeResult.rows[0].video_urls.map(String)
    : [];

  const videoId = crypto.randomUUID();
  const url = `/routes/${encodeURIComponent(realisation.voie_id)}/videos/${videoId}`;

  await client.query(
    `insert into route_videos (id, route_id, file_name, mime_type, content, source_realisation_id) values ($1,$2,$3,$4,$5,$6)`,
    [videoId, realisation.voie_id, fileName, mimeType, content, realisationId],
  );
  const nextRealisationUrls = [...currentRealisationUrls, url];
  await client.query(
    `update realisations set video_urls = $3::jsonb, updated_at = now() where id = $1 and participant_id = $2`,
    [realisationId, participantId, JSON.stringify(nextRealisationUrls)],
  );
  await client.query(
    `
      insert into access_logs (user_id, event_type, success, ip_address, user_agent, details)
      values ($1, 'realisation_video_upload', true, $2, $3, $4::jsonb)
    `,
    [
      authUserId || null,
      ipAddress || null,
      userAgent || null,
      JSON.stringify({
        realisation_id: realisationId,
        route_id: realisation.voie_id,
        video_id: videoId,
        file_name: fileName,
        size_bytes: content.length,
      }),
    ],
  );

  return {
    url,
    videoUrls: nextRealisationUrls,
    routeVideoUrls: currentRouteUrls,
  };
}


export function installRealisationManagementRoutes(app, { requireAuth, pool }) {

  app.post(
    "/realisations/import-thecrag",
    requireAuth,
    express.raw({ type: ["application/vnd.ms-excel", "application/octet-stream"], limit: "8mb" }),
    async (req, res) => {
      const participantId = req.auth?.user?.participantId;
      if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: "Fichier theCrag vide." });
      }
      const startDate = String(req.query.startDate || req.headers["x-thecrag-start-date"] || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        return res.status(400).json({ error: "Date de début theCrag obligatoire (AAAA-MM-JJ)." });
      }

      try {
        const result = await importTheCragRealisations({
          pool,
          participantId,
          buffer: req.body,
          startDate,
        });
        return res.json(result);
      } catch (error) {
        return res.status(error.status || 400).json({ error: error.message || "Import theCrag impossible." });
      }
    },
  );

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
          `select ${REALISATION_RESPONSE_COLUMNS}
           from realisations
           where id = $1`,
          [payload.id],
        );
        if (existing.rowCount) {
          await client.query("rollback");
          if (String(existing.rows[0].participantId) !== String(participantId)) return res.status(409).json({ error: "Identifiant déjà utilisé." });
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
        `
          insert into realisations (
            id, participant_id, session_id, voie_id, date_realisation, style_realisation,
            commentaire, cotation_proposee, nb_essais, mode_realisation, rating, chute, assureur_id, video_urls
          ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
          returning ${REALISATION_RESPONSE_COLUMNS}
        `,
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
      if (error.code === "40001" || error.code === "40P01") return res.status(409).json({ error: "Modification concurrente. Réessayez." });
      res.status(error.status || 500).json({ error: error.message || String(error), fields: error.fields || undefined });
    } finally {
      client?.release();
    }
  });

  app.post(
    "/realisations/:id/videos",
    requireAuth,
    express.raw({ type: ["video/*", "application/octet-stream"], limit: LOCAL_VIDEO_MAX_BYTES }),
    async (req, res) => {
      const participantId = req.auth?.user?.participantId;
      if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });

      const mimeType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      if (!LOCAL_VIDEO_TYPES.has(mimeType)) {
        return res.status(400).json({ error: "Format vidéo refusé. Utilisez MP4, WebM, OGG ou MOV." });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: "Fichier vidéo vide." });
      }
      if (req.body.length > LOCAL_VIDEO_MAX_BYTES) {
        return res.status(413).json({ error: "Vidéo trop volumineuse. Maximum 50 Mo." });
      }

      let client;
      try {
        client = await pool.connect();
        await client.query("begin");
        const result = await persistRealisationVideo({
          client,
          participantId,
          realisationId: req.params.id,
          content: req.body,
          mimeType,
          fileName: decodeVideoFileName(req.headers["x-file-name"]),
          authUserId: req.auth?.user?.id,
          ipAddress: req.ip,
          userAgent: req.headers["user-agent"],
        });
        await client.query("commit");
        return res.status(201).json(result);
      } catch (error) {
        if (client) {
          try { await client.query("rollback"); } catch { /* transaction déjà terminée */ }
        }
        return res.status(error.status || 500).json({ error: error.message || "Chargement de la vidéo impossible." });
      } finally {
        client?.release();
      }
    },
  );

  app.post(
    "/realisations/:id/video-uploads/:uploadId/chunks/:partNumber",
    requireAuth,
    express.raw({ type: "application/octet-stream", limit: VIDEO_UPLOAD_CHUNK_MAX_BYTES }),
    async (req, res) => {
      const participantId = req.auth?.user?.participantId;
      if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });

      try {
        const { uploadId, partNumber, totalParts, totalBytes, mimeType, fileName } = readVideoChunkRequest(req);
        assertVideoChunkBody(req.body);
        await cleanupExpiredVideoChunks(pool);

        const realisationResult = await pool.query(
          `select voie_id, video_urls from realisations where id = $1 and participant_id = $2 limit 1`,
          [req.params.id, participantId],
        );
        if (!realisationResult.rowCount) {
          return res.status(403).json({ error: "Cette réalisation ne vous appartient pas" });
        }
        const realisation = realisationResult.rows[0];
        const currentUrls = Array.isArray(realisation.video_urls) ? realisation.video_urls : [];
        if (currentUrls.length >= 3) {
          return res.status(400).json({ error: "Trois vidéos maximum peuvent être associées à une réalisation." });
        }

        const previous = await pool.query(
          `
            select realisation_id, route_id, file_name, mime_type, total_parts, total_bytes
            from route_video_upload_chunks
            where participant_id = $1 and upload_id = $2
            limit 1
          `,
          [participantId, uploadId],
        );
        if (previous.rowCount) {
          const existing = previous.rows[0];
          const metadataMatches = String(existing.realisation_id) === String(req.params.id)
            && String(existing.route_id) === String(realisation.voie_id)
            && String(existing.file_name) === fileName
            && String(existing.mime_type) === mimeType
            && Number(existing.total_parts) === totalParts
            && Number(existing.total_bytes) === totalBytes;
          if (!metadataMatches) {
            return res.status(409).json({ error: "Les paramètres de ce transfert vidéo ont changé." });
          }
        }

        await pool.query(
          `
            insert into route_video_upload_chunks (
              participant_id, upload_id, part_number, realisation_id, route_id,
              file_name, mime_type, total_parts, total_bytes, content, created_at
            ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
            on conflict (participant_id, upload_id, part_number)
            do update set content = excluded.content, created_at = now()
          `,
          [
            participantId, uploadId, partNumber, req.params.id, realisation.voie_id,
            fileName, mimeType, totalParts, totalBytes, req.body,
          ],
        );
        return res.status(201).json({ ok: true, partNumber, receivedBytes: req.body.length });
      } catch (error) {
        return res.status(error.status || 500).json({ error: error.message || "Chargement du bloc vidéo impossible." });
      }
    },
  );

  app.post("/realisations/:id/video-uploads/:uploadId/complete", requireAuth, async (req, res) => {
    const participantId = req.auth?.user?.participantId;
    if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });

    const uploadId = String(req.params.uploadId || "");
    if (!VIDEO_UPLOAD_ID_PATTERN.test(uploadId)) {
      return res.status(400).json({ error: "Identifiant de transfert vidéo invalide." });
    }

    let client;
    try {
      client = await pool.connect();
      await client.query("begin");

      const chunksResult = await client.query(
        `
          select
            part_number, realisation_id, route_id, file_name, mime_type,
            total_parts, total_bytes, octet_length(content)::integer as content_bytes
          from route_video_upload_chunks
          where participant_id = $1 and upload_id = $2 and realisation_id = $3
          order by part_number asc
          for update
        `,
        [participantId, uploadId, req.params.id],
      );
      const { first, totalBytes, receivedBytes } = validateStoredVideoChunks(
        chunksResult.rows,
        { expectedRealisationId: req.params.id },
      );

      // PostgreSQL assemble les fragments dans leur ordre ; Node ne conserve
      // plus simultanément N buffers puis une seconde copie via Buffer.concat.
      const contentResult = await client.query(
        `
          select string_agg(content, ''::bytea order by part_number) as content
          from route_video_upload_chunks
          where participant_id = $1 and upload_id = $2 and realisation_id = $3
        `,
        [participantId, uploadId, req.params.id],
      );
      const rawContent = contentResult.rows[0]?.content;
      const content = Buffer.isBuffer(rawContent) ? rawContent : Buffer.from(rawContent || []);
      if (content.length !== receivedBytes) {
        const error = new Error("La vidéo assemblée ne correspond pas aux blocs reçus.");
        error.status = 409;
        throw error;
      }

      const result = await persistRealisationVideo({
        client,
        participantId,
        realisationId: req.params.id,
        content,
        mimeType: String(first.mime_type),
        fileName: String(first.file_name),
        authUserId: req.auth?.user?.id,
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
      });
      await client.query(
        `delete from route_video_upload_chunks where participant_id = $1 and upload_id = $2`,
        [participantId, uploadId],
      );
      await client.query("commit");
      return res.status(201).json(result);
    } catch (error) {
      if (client) {
        try { await client.query("rollback"); } catch { /* transaction déjà terminée */ }
      }
      return res.status(error.status || 500).json({ error: error.message || "Assemblage de la vidéo impossible." });
    } finally {
      client?.release();
    }
  });

  app.delete("/realisations/:id/videos/:videoId", requireAuth, async (req, res) => {
    const participantId = req.auth?.user?.participantId;
    if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });

    let client;
    try {
      client = await pool.connect();
      await client.query("begin");

      const realisationResult = await client.query(
        `
          select voie_id, video_urls
          from realisations
          where id = $1 and participant_id = $2
          for update
        `,
        [req.params.id, participantId],
      );
      if (!realisationResult.rowCount) {
        await client.query("rollback");
        return res.status(403).json({ error: "Cette réalisation ne vous appartient pas" });
      }

      const realisation = realisationResult.rows[0];
      const routeId = String(realisation.voie_id);
      const url = `/routes/${encodeURIComponent(routeId)}/videos/${req.params.videoId}`;
      const currentUrls = Array.isArray(realisation.video_urls) ? realisation.video_urls.map(String) : [];
      if (!currentUrls.includes(url)) {
        await client.query("rollback");
        return res.status(404).json({ error: "Cette vidéo n’est pas associée à la réalisation" });
      }

      const nextUrls = currentUrls.filter((item) => item !== url);
      await client.query(
        `update realisations set video_urls = $3::jsonb, updated_at = now() where id = $1 and participant_id = $2`,
        [req.params.id, participantId, JSON.stringify(nextUrls)],
      );

      const sourceVideo = await client.query(
        `
          select file_name
          from route_videos
          where id = $1 and route_id = $2 and source_realisation_id = $3
          for update
        `,
        [req.params.videoId, routeId, req.params.id],
      );

      let deletedPermanently = false;
      if (sourceVideo.rowCount) {
        const otherReferences = await client.query(
          `
            select 1
            from realisations
            where id <> $1 and video_urls ? $2
            limit 1
          `,
          [req.params.id, url],
        );
        if (!otherReferences.rowCount) {
          await client.query(
            `delete from route_videos where id = $1 and route_id = $2 and source_realisation_id = $3`,
            [req.params.videoId, routeId, req.params.id],
          );
          await client.query(
            `update routes set video_urls = array_remove(video_urls, $2), updated_at = now() where id = $1`,
            [routeId, url],
          );
          deletedPermanently = true;
        }
      }

      await client.query(
        `
          insert into access_logs (user_id, event_type, success, ip_address, user_agent, details)
          values ($1, 'realisation_video_delete', true, $2, $3, $4::jsonb)
        `,
        [
          req.auth?.user?.id || null,
          req.ip || null,
          req.headers["user-agent"] || null,
          JSON.stringify({
            realisation_id: req.params.id,
            route_id: routeId,
            video_id: req.params.videoId,
            deleted_permanently: deletedPermanently,
          }),
        ],
      );

      await client.query("commit");
      return res.json({ ok: true, videoUrls: nextUrls, deletedPermanently });
    } catch (error) {
      if (client) {
        try { await client.query("rollback"); } catch { /* transaction déjà terminée */ }
      }
      return res.status(error.status || 500).json({ error: error.message || "Suppression de la vidéo impossible." });
    } finally {
      client?.release();
    }
  });

  app.put("/realisations/:id", requireAuth, async (req, res) => {
    let client;
    try {
      const participantId = req.auth?.user?.participantId;
      const isAdmin = req.auth?.user?.role === "admin";
      if (!isAdmin && !participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });
      const patch = validateRealisationPayload(req.body || {}, { partial: true });
      delete patch.participantId;

      client = await pool.connect();
      await client.query("begin isolation level serializable");
      const currentResult = await client.query(
        `
          select participant_id, session_id, voie_id, date_realisation, style_realisation, mode_realisation, chute, assureur_id, video_urls
          from realisations
          where id = $1 and ($2::boolean or participant_id::text = $3)
          limit 1 for update
        `,
        [req.params.id, isAdmin, String(participantId || "")],
      );
      if (currentResult.rowCount === 0) {
        await client.query("rollback");
        return res.status(403).json({ error: "Cette réalisation ne vous appartient pas" });
      }

      const current = currentResult.rows[0];
      const ownerParticipantId = String(current.participant_id);
      const candidate = rowToIntegrityCandidate(current, patch, ownerParticipantId);
      await assertRealisationIntegrity({ pool: client, realisation: candidate, participantId: ownerParticipantId });

      let videoUrlsForUpdate = null;
      if (req.body?.videoUrls !== undefined) {
        videoUrlsForUpdate = normalizeVideoUrls(req.body.videoUrls);
        await assertVideoUrlsBelongToRoute(client, candidate.voieId, videoUrlsForUpdate);
      } else if (patch.voieId !== undefined && String(patch.voieId) !== String(current.voie_id)) {
        videoUrlsForUpdate = [];
      }

      const result = await client.query(
        `
          update realisations
          set
            session_id = coalesce($2, session_id),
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
          where id = $1 and participant_id = $14
        `,
        [
          req.params.id, patch.sessionId ?? null, patch.voieId ?? null, patch.dateRealisation ?? null,
          patch.styleRealisation ?? null, patch.commentaire ?? null, patch.cotationProposee ?? null,
          patch.nbEssais ?? null, patch.modeRealisation ?? null, patch.rating ?? null, patch.chute ?? null,
          patch.assureurId ?? null, videoUrlsForUpdate === null ? null : JSON.stringify(videoUrlsForUpdate),
          ownerParticipantId,
        ],
      );
      if (result.rowCount === 0) {
        await client.query("rollback");
        return res.status(403).json({ error: "Cette réalisation ne vous appartient pas" });
      }
      await client.query("commit");
      res.json({ ok: true, videoUrls: videoUrlsForUpdate });
    } catch (error) {
      if (client) await client.query("rollback").catch(() => {});
      if (error.code === "40001" || error.code === "40P01") return res.status(409).json({ error: "Modification concurrente. Réessayez." });
      res.status(error.status || 500).json({ error: error.message || String(error), fields: error.fields || undefined });
    } finally {
      client?.release();
    }
  });

  app.delete("/realisations/me", requireAuth, async (req, res) => {
    const participantId = req.auth?.user?.participantId;
    if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });

    let client;
    try {
      client = await pool.connect();
      await client.query("begin");
      await client.query(
        `delete from route_video_upload_chunks where participant_id = $1`,
        [String(participantId)],
      );
      await client.query(
        `
          delete from route_videos
          where source_realisation_id in (
            select id from realisations where participant_id = $1
          )
        `,
        [String(participantId)],
      );
      const result = await client.query(
        `delete from realisations where participant_id = $1`,
        [String(participantId)],
      );
      await client.query("commit");
      return res.json({ ok: true, affected: result.rowCount });
    } catch (error) {
      if (client) {
        try { await client.query("rollback"); } catch { /* transaction déjà terminée */ }
      }
      return res.status(error.status || 500).json({ error: error.message || "Reset des réalisations impossible." });
    } finally {
      client?.release();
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
      res.status(error.status || 500).json({ error: error.message || String(error), fields: error.fields || undefined });
    }
  });
}

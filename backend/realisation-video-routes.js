import express from "express";
import { persistRealisationVideo } from "./realisation-video-service.js";
import {
  LOCAL_VIDEO_MAX_BYTES,
  LOCAL_VIDEO_TYPES,
  VIDEO_UPLOAD_CHUNK_MAX_BYTES,
  VIDEO_UPLOAD_ID_PATTERN,
  assertVideoChunkBody,
  cleanupExpiredVideoChunks,
  decodeVideoFileName,
  readVideoChunkRequest,
  storeVideoUploadChunk,
  validateStoredVideoChunks,
} from "./video-upload-policy.js";
import { withTransaction } from "./admin-users/database.js";

export function installRealisationVideoRoutes(app, { requireAuth, pool }) {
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

      try {
        const result = await withTransaction(pool, (client) => persistRealisationVideo({
          client,
          participantId,
          realisationId: req.params.id,
          content: req.body,
          mimeType,
          fileName: decodeVideoFileName(req.headers["x-file-name"]),
          authUserId: req.auth?.user?.id,
          ipAddress: req.ip,
          userAgent: req.headers["user-agent"],
        }));
        return res.status(201).json(result);
      } catch (error) {
        return res.status(error.status || 500).json({ error: error.message || "Chargement de la vidéo impossible." });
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
          `select realisation_id, route_id, file_name, mime_type, total_parts, total_bytes
           from route_video_upload_chunks
           where participant_id = $1 and upload_id = $2
           limit 1`,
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

        await storeVideoUploadChunk(pool, {
          ownerKey: String(participantId),
          uploadId,
          partNumber,
          realisationId: req.params.id,
          routeId: realisation.voie_id,
          fileName,
          mimeType,
          totalParts,
          totalBytes,
          content: req.body,
        });
        return res.status(201).json({ ok: true, partNumber, receivedBytes: req.body.length });
      } catch (error) {
        return res.status(error.status || 500).json({ error: error.message || "Chargement du bloc vidéo impossible." });
      }
    },
  );

  app.delete("/realisations/:id/video-uploads/:uploadId", requireAuth, async (req, res) => {
    const participantId = req.auth?.user?.participantId;
    if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });
    const uploadId = String(req.params.uploadId || "");
    if (!VIDEO_UPLOAD_ID_PATTERN.test(uploadId)) {
      return res.status(400).json({ error: "Identifiant de transfert vidéo invalide." });
    }
    await pool.query(
      `delete from route_video_upload_chunks
       where participant_id = $1 and upload_id = $2 and realisation_id = $3`,
      [String(participantId), uploadId, req.params.id],
    );
    return res.json({ ok: true });
  });

  app.post("/realisations/:id/video-uploads/:uploadId/complete", requireAuth, async (req, res) => {
    const participantId = req.auth?.user?.participantId;
    if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });

    const uploadId = String(req.params.uploadId || "");
    if (!VIDEO_UPLOAD_ID_PATTERN.test(uploadId)) {
      return res.status(400).json({ error: "Identifiant de transfert vidéo invalide." });
    }

    try {
      const result = await withTransaction(pool, async (client) => {
        const chunksResult = await client.query(
          `select part_number, realisation_id, route_id, file_name, mime_type,
                  total_parts, total_bytes, octet_length(content)::integer as content_bytes
           from route_video_upload_chunks
           where participant_id = $1 and upload_id = $2 and realisation_id = $3
           order by part_number asc
           for update`,
          [participantId, uploadId, req.params.id],
        );
        const { receivedBytes } = validateStoredVideoChunks(
          chunksResult.rows,
          { expectedRealisationId: req.params.id },
        );
        const contentResult = await client.query(
          `select string_agg(content, ''::bytea order by part_number) as content
           from route_video_upload_chunks
           where participant_id = $1 and upload_id = $2 and realisation_id = $3`,
          [participantId, uploadId, req.params.id],
        );
        const rawContent = contentResult.rows[0]?.content;
        const content = Buffer.isBuffer(rawContent) ? rawContent : Buffer.from(rawContent || []);
        if (content.length !== receivedBytes) {
          const error = new Error("La vidéo assemblée ne correspond pas aux blocs reçus.");
          error.status = 409;
          throw error;
        }
        const first = chunksResult.rows[0];
        const persisted = await persistRealisationVideo({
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
        return persisted;
      });
      return res.status(201).json(result);
    } catch (error) {
      return res.status(error.status || 500).json({ error: error.message || "Assemblage de la vidéo impossible." });
    }
  });

  app.delete("/realisations/:id/videos/:videoId", requireAuth, async (req, res) => {
    const participantId = req.auth?.user?.participantId;
    if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });

    try {
      const result = await withTransaction(pool, async (client) => {
        const realisationResult = await client.query(
          `select voie_id, video_urls
           from realisations
           where id = $1 and participant_id = $2
           for update`,
          [req.params.id, participantId],
        );
        if (!realisationResult.rowCount) {
          const error = new Error("Cette réalisation ne vous appartient pas");
          error.status = 403;
          throw error;
        }

        const realisation = realisationResult.rows[0];
        const routeId = String(realisation.voie_id);
        const url = `/routes/${encodeURIComponent(routeId)}/videos/${req.params.videoId}`;
        const currentUrls = Array.isArray(realisation.video_urls) ? realisation.video_urls.map(String) : [];
        if (!currentUrls.includes(url)) {
          const error = new Error("Cette vidéo n’est pas associée à la réalisation");
          error.status = 404;
          throw error;
        }

        const nextUrls = currentUrls.filter((item) => item !== url);
        await client.query(
          `update realisations set video_urls = $3::jsonb, updated_at = now() where id = $1 and participant_id = $2`,
          [req.params.id, participantId, JSON.stringify(nextUrls)],
        );
        const sourceVideo = await client.query(
          `select file_name
           from route_videos
           where id = $1 and route_id = $2 and source_realisation_id = $3
           for update`,
          [req.params.videoId, routeId, req.params.id],
        );
        let deletedPermanently = false;
        if (sourceVideo.rowCount) {
          const otherReferences = await client.query(
            `select 1 from realisations where id <> $1 and video_urls ? $2 limit 1`,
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
          `insert into access_logs (user_id, event_type, success, ip_address, user_agent, details)
           values ($1, 'realisation_video_delete', true, $2, $3, $4::jsonb)`,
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
        return { ok: true, videoUrls: nextUrls, deletedPermanently };
      });
      return res.json(result);
    } catch (error) {
      return res.status(error.status || 500).json({
        error: error.message || "Suppression de la vidéo impossible.",
      });
    }
  });
}

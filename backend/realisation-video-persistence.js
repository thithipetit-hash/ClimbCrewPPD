import crypto from "node:crypto";
import { assertVideoContent } from "./video-upload-policy.js";

export async function persistRealisationVideo({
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

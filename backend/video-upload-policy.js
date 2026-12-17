const VIDEO_CHUNK_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
let nextVideoChunkCleanupAt = 0;

export const LOCAL_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const VIDEO_UPLOAD_CHUNK_MAX_BYTES = 1024 * 1024;
export const VIDEO_UPLOAD_MAX_PARTS = 80;
export const VIDEO_UPLOAD_ID_PATTERN = /^[A-Za-z0-9._-]{8,120}$/;
export const VIDEO_UPLOAD_OWNER_PENDING_MAX_BYTES = 150 * 1024 * 1024;
export const VIDEO_UPLOAD_GLOBAL_PENDING_MAX_BYTES = 1024 * 1024 * 1024;
export const VIDEO_UPLOAD_OWNER_PENDING_MAX_UPLOADS = 6;
export const VIDEO_UPLOAD_GLOBAL_PENDING_MAX_UPLOADS = 100;
export const LOCAL_VIDEO_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
]);

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function decodeVideoFileName(value) {
  let fileName = "video";
  try {
    fileName = decodeURIComponent(String(value || "video"));
  } catch {
    fileName = "video";
  }
  return fileName.replace(/[\r\n]/g, "").slice(0, 180) || "video";
}

function parseInteger(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return NaN;
  const parsed = Number(raw);
  return Number.isInteger(parsed) ? parsed : NaN;
}

export function readVideoChunkRequest(req) {
  const uploadId = String(req.params?.uploadId || "");
  const partNumber = parseInteger(req.params?.partNumber);
  const totalParts = parseInteger(req.headers?.["x-total-parts"]);
  const totalBytes = parseInteger(req.headers?.["x-total-bytes"]);
  const mimeType = String(req.headers?.["x-video-mime-type"] || "").trim().toLowerCase();
  const fileName = decodeVideoFileName(req.headers?.["x-file-name"]);

  if (!VIDEO_UPLOAD_ID_PATTERN.test(uploadId)) {
    throw httpError(400, "Identifiant de transfert vidéo invalide.");
  }
  if (!Number.isInteger(totalParts) || totalParts < 1 || totalParts > VIDEO_UPLOAD_MAX_PARTS) {
    throw httpError(400, "Nombre de blocs vidéo invalide.");
  }
  if (!Number.isInteger(partNumber) || partNumber < 0 || partNumber >= totalParts) {
    throw httpError(400, "Numéro de bloc vidéo invalide.");
  }
  if (!Number.isInteger(totalBytes) || totalBytes < 1 || totalBytes > LOCAL_VIDEO_MAX_BYTES) {
    throw httpError(400, "Taille totale de vidéo invalide.");
  }
  if (!LOCAL_VIDEO_TYPES.has(mimeType)) {
    throw httpError(400, "Format vidéo refusé. Utilisez MP4, WebM, OGG ou MOV.");
  }

  return { uploadId, partNumber, totalParts, totalBytes, mimeType, fileName };
}

export function assertVideoChunkBody(body) {
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw httpError(400, "Bloc vidéo vide.");
  }
  if (body.length > VIDEO_UPLOAD_CHUNK_MAX_BYTES) {
    throw httpError(413, "Bloc vidéo trop volumineux.");
  }
}

export function validateStoredVideoChunks(rows, {
  expectedRouteId = null,
  expectedRealisationId = null,
} = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw httpError(400, "Aucun bloc vidéo reçu pour ce transfert.");
  }

  const first = rows[0];
  const totalParts = Number(first.total_parts);
  const totalBytes = Number(first.total_bytes);
  if (!Number.isInteger(totalParts) || totalParts < 1 || totalParts > VIDEO_UPLOAD_MAX_PARTS || rows.length !== totalParts) {
    throw httpError(409, "Le transfert vidéo est incomplet.");
  }
  if (!Number.isInteger(totalBytes) || totalBytes < 1 || totalBytes > LOCAL_VIDEO_MAX_BYTES) {
    throw httpError(409, "La taille de la vidéo assemblée est invalide.");
  }
  if (!LOCAL_VIDEO_TYPES.has(String(first.mime_type || "").toLowerCase())) {
    throw httpError(400, "Format vidéo refusé. Utilisez MP4, WebM, OGG ou MOV.");
  }

  let receivedBytes = 0;
  rows.forEach((row, index) => {
    const consistent = Number(row.part_number) === index
      && String(row.route_id) === String(first.route_id)
      && String(row.realisation_id) === String(first.realisation_id)
      && String(row.file_name) === String(first.file_name)
      && String(row.mime_type) === String(first.mime_type)
      && Number(row.total_parts) === totalParts
      && Number(row.total_bytes) === totalBytes;
    if (!consistent) throw httpError(409, "Les blocs de la vidéo ne sont pas cohérents.");
    const chunkBytes = Number(row.content_bytes);
    if (!Number.isInteger(chunkBytes) || chunkBytes < 1 || chunkBytes > VIDEO_UPLOAD_CHUNK_MAX_BYTES) {
      throw httpError(409, "Taille de bloc vidéo invalide.");
    }
    receivedBytes += chunkBytes;
  });

  if (expectedRouteId !== null && String(first.route_id) !== String(expectedRouteId)) {
    throw httpError(409, "Les blocs de la vidéo ne correspondent pas à la voie attendue.");
  }
  if (expectedRealisationId !== null && String(first.realisation_id) !== String(expectedRealisationId)) {
    throw httpError(409, "Les blocs de la vidéo ne correspondent pas à la réalisation attendue.");
  }
  if (receivedBytes !== totalBytes || receivedBytes > LOCAL_VIDEO_MAX_BYTES) {
    throw httpError(409, "La taille de la vidéo assemblée est invalide.");
  }

  return { first, totalParts, totalBytes, receivedBytes };
}

export async function cleanupExpiredVideoChunks(pool) {
  const now = Date.now();
  if (now < nextVideoChunkCleanupAt) return;
  nextVideoChunkCleanupAt = now + VIDEO_CHUNK_CLEANUP_INTERVAL_MS;
  try {
    await pool.query("delete from route_video_upload_chunks where created_at < now() - interval '24 hours'");
  } catch (error) {
    nextVideoChunkCleanupAt = 0;
    throw error;
  }
}

export async function storeVideoUploadChunk(pool, {
  ownerKey, uploadId, partNumber, realisationId, routeId,
  fileName, mimeType, totalParts, totalBytes, content,
}) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    // Sérialise le calcul et l'insertion : deux blocs parallèles ne peuvent
    // pas franchir ensemble les plafonds de stockage temporaire.
    await client.query("select pg_advisory_xact_lock($1)", [1_728_901_113]);
    const usage = await client.query(
      `select
         coalesce(sum(octet_length(content)) filter (where participant_id = $1), 0)::bigint as owner_bytes,
         coalesce(sum(octet_length(content)), 0)::bigint as global_bytes,
         coalesce(max(octet_length(content)) filter (
           where participant_id = $1 and upload_id = $2 and part_number = $3
         ), 0)::bigint as replaced_bytes,
         (count(distinct upload_id) filter (where participant_id = $1))::integer as owner_uploads,
         count(distinct (participant_id, upload_id))::integer as global_uploads,
         coalesce(bool_or(participant_id = $1 and upload_id = $2), false) as upload_exists
       from route_video_upload_chunks`,
      [ownerKey, uploadId, partNumber],
    );
    const ownerBytes = Number(usage.rows[0]?.owner_bytes || 0);
    const globalBytes = Number(usage.rows[0]?.global_bytes || 0);
    const replacedBytes = Number(usage.rows[0]?.replaced_bytes || 0);
    const ownerUploads = Number(usage.rows[0]?.owner_uploads || 0);
    const globalUploads = Number(usage.rows[0]?.global_uploads || 0);
    const uploadExists = usage.rows[0]?.upload_exists === true;
    const addedBytes = content.length - replacedBytes;
    if (ownerBytes + addedBytes > VIDEO_UPLOAD_OWNER_PENDING_MAX_BYTES
      || globalBytes + addedBytes > VIDEO_UPLOAD_GLOBAL_PENDING_MAX_BYTES
      || (!uploadExists && ownerUploads >= VIDEO_UPLOAD_OWNER_PENDING_MAX_UPLOADS)
      || (!uploadExists && globalUploads >= VIDEO_UPLOAD_GLOBAL_PENDING_MAX_UPLOADS)) {
      throw httpError(429, "Quota temporaire de transferts vidéo atteint. Termine ou annule un transfert en cours.");
    }

    await client.query(
      `insert into route_video_upload_chunks
       (participant_id, upload_id, part_number, realisation_id, route_id,
        file_name, mime_type, total_parts, total_bytes, content, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
       on conflict (participant_id, upload_id, part_number)
       do update set content=excluded.content, created_at=now()`,
      [ownerKey, uploadId, partNumber, realisationId, routeId, fileName, mimeType, totalParts, totalBytes, content],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// Container signature check, not a full media decoder.
export function assertVideoContent(content, mimeType) {
  if (!Buffer.isBuffer(content) || !content.length) throw httpError(400, "Vidéo vide.");
  if (content.length > LOCAL_VIDEO_MAX_BYTES) throw httpError(413, "Vidéo trop volumineuse.");
  const box = content.toString("ascii", 4, 8);
  const bmff = content.length >= 12 && box === "ftyp";
  const valid = mimeType === "video/mp4" ? bmff
    : mimeType === "video/quicktime" ? bmff || (content.length >= 8 && ["moov", "mdat", "wide", "free"].includes(box))
    : mimeType === "video/webm" ? content.subarray(0, 4).toString("hex") === "1a45dfa3"
    : mimeType === "video/ogg" ? content.subarray(0, 4).toString("ascii") === "OggS" : false;
  if (!valid) throw httpError(415, "Le contenu ne correspond pas au format vidéo annoncé.");
}

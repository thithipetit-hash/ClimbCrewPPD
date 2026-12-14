import crypto from "node:crypto";
import { getPool } from "./database.js";
import {
  REMOTE_CUSTOM_AVATAR_MARKER,
  serializeParticipant,
} from "./participant-privacy-service.js";

const CUSTOM_AVATAR_MAX_CHARS = 450_000;
const WEBP_DATA_URL_PREFIX = "data:image/webp;base64,";

function currentUser(req) {
  return req.auth?.user || req.enhancementAuth?.user || null;
}

function participantIdForUser(user) {
  return String(user?.participantId || user?.participant_id || "");
}

function userIsAdmin(user) {
  return Boolean(user && (user.role === "admin" || user.is_admin));
}

function isWebpBuffer(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.length >= 12
    && buffer.subarray(0, 4).toString("ascii") === "RIFF"
    && buffer.subarray(8, 12).toString("ascii") === "WEBP";
}

/** Décode et contrôle réellement le WebP avant stockage ou diffusion. */
export function decodeCustomAvatarDataUrl(value) {
  const dataUrl = String(value || "");
  if (!dataUrl.startsWith(WEBP_DATA_URL_PREFIX) || dataUrl.length > CUSTOM_AVATAR_MAX_CHARS) {
    throw new Error("L’image personnalisée doit être un WebP 512×512 de moins de 450 Ko.");
  }

  const encoded = dataUrl.slice(WEBP_DATA_URL_PREFIX.length);
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error("L’image personnalisée WebP est invalide.");
  }

  const buffer = Buffer.from(encoded, "base64");
  if (!isWebpBuffer(buffer)) {
    throw new Error("L’image personnalisée ne contient pas un WebP valide.");
  }
  return buffer;
}

/**
 * La valeur `remote` est un petit marqueur de compatibilité frontend : elle
 * signifie « conserver l'image déjà stockée » sans retransmettre le Base64.
 */
export function resolveCustomAvatarUpdate(value) {
  if (value === undefined || value === null || value === REMOTE_CUSTOM_AVATAR_MARKER) {
    return { keepExisting: true, value: null };
  }
  if (value === "") return { keepExisting: false, value: "" };
  decodeCustomAvatarDataUrl(value);
  return { keepExisting: false, value: String(value) };
}

function cleanChoice(value, fallback) {
  const normalized = String(value || fallback).trim().toLowerCase();
  return /^[a-z0-9_]{2,40}$/.test(normalized) ? normalized : fallback;
}

function optionalMetric(body, field, { min = 0, max = 1000, integer = false } = {}) {
  if (!Object.prototype.hasOwnProperty.call(body, field)) return undefined;
  const raw = body[field];
  if (raw === "" || raw === null || raw === undefined) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`${field} doit être compris entre ${min} et ${max}.`);
  }
  return value;
}

function cleanSexe(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (["", "h", "m", "f"].includes(normalized)) {
    return normalized === "m" ? "h" : normalized;
  }
  throw new Error("Le sexe doit être Homme, Femme ou Non précisé.");
}

/** Remplace PATCH /participants/me/profile sans renvoyer l'image Base64. */
export async function updateOwnParticipantProfile(req, res) {
  const user = currentUser(req);
  const participantId = Number(participantIdForUser(user));
  if (!Number.isInteger(participantId) || participantId <= 0) {
    return res.status(409).json({ error: "Le compte n'est pas relié à une fiche grimpeur" });
  }

  try {
    const body = req.body || {};
    const hasField = (field) => Object.prototype.hasOwnProperty.call(body, field);

    // PATCH doit être réellement partiel : une modification de l'avatar ou de
    // la confidentialité ne doit jamais effacer le sexe déjà enregistré (et inversement).
    const avatarId = hasField("avatarId") ? cleanChoice(body.avatarId, "gecko") : null;
    const crestId = hasField("crestId") ? cleanChoice(body.crestId, "cristal") : null;
    if (hasField("physicalProfilePublic") && typeof body.physicalProfilePublic !== "boolean") {
      return res.status(400).json({ error: "Visibilité du profil physique invalide" });
    }
    const profilePublic = hasField("profilePublic") ? body.profilePublic !== false : null;
    const customAvatar = resolveCustomAvatarUpdate(body.customAvatarImage);
    const sexe = hasField("sexe") ? cleanSexe(body.sexe) : null;
    const metrics = [
      optionalMetric(body, "heightCm", { min: 80, max: 250 }),
      optionalMetric(body, "weightKg", { min: 20, max: 250 }),
      optionalMetric(body, "armSpanCm", { min: 80, max: 280 }),
      optionalMetric(body, "standingReachCm", { min: 100, max: 350 }),
      optionalMetric(body, "gripStrengthRightKg", { min: 0, max: 150 }),
      optionalMetric(body, "gripStrengthLeftKg", { min: 0, max: 150 }),
      optionalMetric(body, "hang20mmSeconds", { min: 0, max: 600 }),
      optionalMetric(body, "jugHangSeconds", { min: 0, max: 600 }),
      optionalMetric(body, "strictPullups", { min: 0, max: 200, integer: true }),
      optionalMetric(body, "flexedArmHangSeconds", { min: 0, max: 300 }),
      optionalMetric(body, "weightedPullupKg", { min: 0, max: 200 }),
      optionalMetric(body, "hipMobilityCm", { min: 0, max: 300 }),
    ];

    const result = await getPool().query(
      `
        update participants
        set avatar_id = coalesce($2, avatar_id),
            crest_id = coalesce($3, crest_id),
            profile_public = coalesce($4::boolean, profile_public),
            physical_profile_public = case
              when coalesce($4::boolean, profile_public) is not true
                or annee_naissance is null or annee_naissance >= extract(year from current_date) - 18 then false
              else coalesce($32::boolean, physical_profile_public) end,
            custom_avatar_image = case when $5::boolean then custom_avatar_image else $6 end,
            sexe = coalesce($7, sexe),
            height_cm = case when $8::boolean then $9 else height_cm end,
            weight_kg = case when $10::boolean then $11 else weight_kg end,
            arm_span_cm = case when $12::boolean then $13 else arm_span_cm end,
            standing_reach_cm = case when $14::boolean then $15 else standing_reach_cm end,
            grip_strength_right_kg = case when $16::boolean then $17 else grip_strength_right_kg end,
            grip_strength_left_kg = case when $18::boolean then $19 else grip_strength_left_kg end,
            hang_20mm_seconds = case when $20::boolean then $21 else hang_20mm_seconds end,
            jug_hang_seconds = case when $22::boolean then $23 else jug_hang_seconds end,
            strict_pullups = case when $24::boolean then $25 else strict_pullups end,
            flexed_arm_hang_seconds = case when $26::boolean then $27 else flexed_arm_hang_seconds end,
            weighted_pullup_kg = case when $28::boolean then $29 else weighted_pullup_kg end,
            hip_mobility_cm = case when $30::boolean then $31 else hip_mobility_cm end
        where id = $1
        returning
          id, nom, prenom, email, login_email, passport, sexe, cotisation, ffme, annee_naissance,
          initiateur_sae, initiateur_sne,
          can_encadrer, can_referer, can_admin, avatar_id, crest_id, profile_public, physical_profile_public, cpr_reset_at,
          height_cm, weight_kg, arm_span_cm, standing_reach_cm, grip_strength_right_kg,
          grip_strength_left_kg, hang_20mm_seconds, jug_hang_seconds, strict_pullups, flexed_arm_hang_seconds, weighted_pullup_kg, hip_mobility_cm,
          (coalesce(custom_avatar_image, '') <> '') as has_custom_avatar
      `,
      [
        participantId,
        avatarId,
        crestId,
        profilePublic,
        customAvatar.keepExisting,
        customAvatar.value,
        sexe,
        hasField("heightCm"), metrics[0],
        hasField("weightKg"), metrics[1],
        hasField("armSpanCm"), metrics[2],
        hasField("standingReachCm"), metrics[3],
        hasField("gripStrengthRightKg"), metrics[4],
        hasField("gripStrengthLeftKg"), metrics[5],
        hasField("hang20mmSeconds"), metrics[6],
        hasField("jugHangSeconds"), metrics[7],
        hasField("strictPullups"), metrics[8],
        hasField("flexedArmHangSeconds"), metrics[9],
        hasField("weightedPullupKg"), metrics[10],
        hasField("hipMobilityCm"), metrics[11],
        body.physicalProfilePublic ?? null,
      ],
    );

    if (!result.rowCount) return res.status(404).json({ error: "Grimpeur introuvable" });
    return res.json(serializeParticipant(result.rows[0], { isOwner: true }));
  } catch (error) {
    if (/image personnalisée|WebP|sexe|heightCm|weightKg|armSpanCm|standingReachCm|gripStrength|hang20mm|strictPullups|weightedPullup|hipMobility/i.test(String(error.message || ""))) {
      return res.status(400).json({ error: error.message });
    }
    console.error("PATCH /participants/me/profile", error);
    return res.status(500).json({ error: "Enregistrement du profil impossible" });
  }
}

/**
 * Diffuse le WebP uniquement à un membre autorisé. Un profil privé reste visible
 * seulement par son propriétaire ou un administrateur.
 */
export async function getParticipantCustomAvatar(req, res) {
  const participantId = Number(req.params?.id);
  if (!Number.isInteger(participantId) || participantId <= 0) {
    return res.status(400).json({ error: "Identifiant du grimpeur invalide" });
  }

  try {
    const result = await getPool().query(
      `select id, profile_public, custom_avatar_image from participants where id = $1 limit 1`,
      [participantId],
    );
    const participant = result.rows[0];
    if (!participant) return res.status(404).json({ error: "Grimpeur introuvable" });

    const user = currentUser(req);
    const isOwner = participantIdForUser(user) === String(participant.id);
    if (!participant.profile_public && !isOwner && !userIsAdmin(user)) {
      return res.status(403).json({ error: "Avatar privé" });
    }
    if (!participant.custom_avatar_image) {
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(404).json({ error: "Aucune image personnalisée" });
    }

    const buffer = decodeCustomAvatarDataUrl(participant.custom_avatar_image);
    const etag = `"sha256-${crypto.createHash("sha256").update(buffer).digest("hex")}"`;

    res.setHeader("Cache-Control", "private, max-age=0, must-revalidate");
    res.setHeader("ETag", etag);
    res.vary("Cookie");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (String(req.headers?.["if-none-match"] || "") === etag) {
      return res.status(304).end();
    }

    res.setHeader("Content-Type", "image/webp");
    res.setHeader("Content-Length", String(buffer.length));
    return res.status(200).send(buffer);
  } catch (error) {
    console.error("GET /participants/:id/avatar", error);
    return res.status(500).json({ error: "Chargement de l’avatar impossible" });
  }
}

import { getPool } from "./database.js";
import { getFfmeAgeCategory } from "../../shared/ffme-age-categories.js";

// Marqueur compact conservé pour compatibilité avec le flux de mise à jour du
// frontend. Il remplace l'ancien contenu Base64 dans les réponses JSON.
export const REMOTE_CUSTOM_AVATAR_MARKER = "remote";
const MAX_REALISATIONS_PAGE_SIZE = 200;

function avatarMetadata(row, visible = true) {
  const hasCustomAvatar = Boolean(
    visible && (row.has_custom_avatar ?? Boolean(row.custom_avatar_image)),
  );
  return {
    hasCustomAvatar,
    customAvatarImage: hasCustomAvatar ? REMOTE_CUSTOM_AVATAR_MARKER : "",
  };
}

function parseBoundedInteger(value, { name, min, max }) {
  const text = String(value ?? "").trim();
  if (!/^\d+$/.test(text)) {
    throw new RangeError(`${name} doit être un entier compris entre ${min} et ${max}.`);
  }
  const parsed = Number.parseInt(text, 10);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new RangeError(`${name} doit être un entier compris entre ${min} et ${max}.`);
  }
  return parsed;
}

export function parseRealisationsWindow(query = {}) {
  const hasLimit = String(query.limit ?? "").trim() !== "";
  const hasOffset = String(query.offset ?? "").trim() !== "";

  if (!hasLimit && !hasOffset) {
    return { paginated: false, limit: null, offset: 0 };
  }
  if (!hasLimit) {
    throw new RangeError("offset nécessite aussi un paramètre limit.");
  }

  return {
    paginated: true,
    limit: parseBoundedInteger(query.limit, { name: "limit", min: 1, max: MAX_REALISATIONS_PAGE_SIZE }),
    offset: hasOffset
      ? parseBoundedInteger(query.offset, { name: "offset", min: 0, max: 1_000_000 })
      : 0,
  };
}

function physicalProfile(row, isOwner = false) {
  // Avec la seule année de naissance, la majorité est certaine après l'année des 18 ans.
  const canShare = row.profile_public === true && Number.isInteger(row.annee_naissance)
    && row.annee_naissance < new Date().getUTCFullYear() - 18;
  const shared = canShare && row.physical_profile_public === true;
  if (!shared && !isOwner) return { physicalProfilePublic: false };
  return {
    physicalProfilePublic: shared,
    ...(isOwner ? { canSharePhysicalProfile: canShare } : {}),
    heightCm: row.height_cm == null ? null : Number(row.height_cm),
    weightKg: row.weight_kg == null ? null : Number(row.weight_kg),
    armSpanCm: row.arm_span_cm == null ? null : Number(row.arm_span_cm),
    standingReachCm: row.standing_reach_cm == null ? null : Number(row.standing_reach_cm),
    gripStrengthRightKg: row.grip_strength_right_kg == null ? null : Number(row.grip_strength_right_kg),
    gripStrengthLeftKg: row.grip_strength_left_kg == null ? null : Number(row.grip_strength_left_kg),
    hang20mmSeconds: row.hang_20mm_seconds == null ? null : Number(row.hang_20mm_seconds),
    jugHangSeconds: row.jug_hang_seconds == null ? null : Number(row.jug_hang_seconds),
    strictPullups: row.strict_pullups == null ? null : Number(row.strict_pullups),
    flexedArmHangSeconds: row.flexed_arm_hang_seconds == null ? null : Number(row.flexed_arm_hang_seconds),
    weightedPullupKg: row.weighted_pullup_kg == null ? null : Number(row.weighted_pullup_kg),
    hipMobilityCm: row.hip_mobility_cm == null ? null : Number(row.hip_mobility_cm),
  };
}

/**
 * Sérialisation complète d'un grimpeur, réservée à son propre compte et aux
 * administrateurs. `login_email` est prioritaire : `email` reste une colonne
 * de compatibilité pendant la transition du modèle de données.
 */
export function serializeParticipant(row, { isOwner = false } = {}) {
  return {
    id: String(row.id),
    nom: row.nom,
    prenom: row.prenom,
    email: row.login_email || row.email || "",
    passport: row.passport,
    passportDecouverte: Boolean(row.passport_decouverte),
    passeportFfme: Boolean(row.passeport_ffme),
    sexe: row.sexe,
    anneeNaissance: row.annee_naissance ?? null,
    categorieFfme: getFfmeAgeCategory(row.annee_naissance),
    cotisation: Boolean(row.cotisation),
    cotisationPrecedente: Boolean(row.cotisation_precedente),
    ffme: Boolean(row.ffme),
    initiateurSae: Boolean(row.initiateur_sae),
    initiateurSne: Boolean(row.initiateur_sne),
    canEncadrer: Boolean(row.can_encadrer),
    canReferer: Boolean(row.can_referer),
    canAdmin: Boolean(row.can_admin),
    accountAssociated: Boolean(row.account_associated),
    avatarId: row.avatar_id || "gecko",
    crestId: row.crest_id || "cristal",
    profilePublic: row.profile_public !== false,
    cprResetAt: row.cpr_reset_at || null,
    ...physicalProfile(row, isOwner),
    ...avatarMetadata(row),
  };
}

/**
 * Vue d'un profil public pour les autres membres.
 *
 * Le profil d'escalade peut être consulté, y compris son avatar et sa
 * progression. Le passeport, l'état de cotisation, le statut FFME et les
 * qualifications fédérales affichées par badge sont partagés entre membres
 * authentifiés ; les coordonnées et droits administrateur restent privés.
 */
export function serializePublicParticipant(row) {
  return {
    id: String(row.id),
    nom: row.nom,
    prenom: row.prenom,
    email: "",
    passport: row.passport,
    passportDecouverte: Boolean(row.passport_decouverte),
    passeportFfme: Boolean(row.passeport_ffme),
    sexe: row.sexe,
    categorieFfme: getFfmeAgeCategory(row.annee_naissance),
    cotisation: Boolean(row.cotisation),
    ffme: Boolean(row.ffme),
    initiateurSae: Boolean(row.initiateur_sae),
    initiateurSne: Boolean(row.initiateur_sne),
    canEncadrer: Boolean(row.can_encadrer),
    canReferer: Boolean(row.can_referer),
    canAdmin: false,
    avatarId: row.avatar_id || "gecko",
    crestId: row.crest_id || "cristal",
    profilePublic: true,
    cprResetAt: row.cpr_reset_at || null,
    ...physicalProfile(row),
    ...avatarMetadata(row),
  };
}

/**
 * Vue minimale d'un profil privé.
 *
 * Le nom, le passeport, l'état de cotisation, le statut FFME et les rôles
 * opérationnels restent disponibles afin que la vie du club et les inscriptions
 * continuent de fonctionner. Les qualifications et les données de progression
 * ne sont pas exposées lorsqu'un profil est privé.
 */
export function serializePrivateParticipant(row) {
  return {
    id: String(row.id),
    nom: row.nom,
    prenom: row.prenom,
    email: "",
    passport: row.passport,
    passportDecouverte: Boolean(row.passport_decouverte),
    passeportFfme: Boolean(row.passeport_ffme),
    sexe: "",
    cotisation: Boolean(row.cotisation),
    ffme: Boolean(row.ffme),
    initiateurSae: false,
    initiateurSne: false,
    canEncadrer: Boolean(row.can_encadrer),
    canReferer: Boolean(row.can_referer),
    canAdmin: false,
    avatarId: "gecko",
    crestId: "cristal",
    profilePublic: false,
    ...avatarMetadata(row, false),
  };
}

/**
 * Remplace GET /participants du serveur historique.
 *
 * Le Base64 n'est plus sélectionné ni renvoyé dans la liste. Seul un booléen
 * indique qu'une image personnalisée existe ; l'image elle-même passe par
 * GET /participants/:id/avatar.
 *
 * - administrateur ou propriétaire : vue complète ;
 * - autre membre + profil public : profil d'escalade sans données privées ;
 * - autre membre + profil privé : vue opérationnelle minimale.
 */
export async function listParticipantsWithPrivacy(req, res) {
  try {
    const result = await getPool().query(`
      select
        id, nom, prenom, email, login_email, passport, passport_decouverte, passeport_ffme, sexe, cotisation, cotisation_precedente, ffme,
        annee_naissance,
        initiateur_sae, initiateur_sne,
        can_encadrer, can_referer, can_admin, avatar_id, crest_id,
        exists(select 1 from users u where u.participant_id::text = participants.id::text) as account_associated,
        profile_public, physical_profile_public, cpr_reset_at, height_cm, weight_kg, arm_span_cm, standing_reach_cm,
        grip_strength_right_kg, grip_strength_left_kg, hang_20mm_seconds, jug_hang_seconds, strict_pullups,
        flexed_arm_hang_seconds, weighted_pullup_kg, hip_mobility_cm,
        (coalesce(custom_avatar_image, '') <> '') as has_custom_avatar
      from participants
      order by prenom asc, nom asc
    `);

    const ownParticipantId = String(req.auth?.user?.participantId || "");
    const isAdmin = req.auth?.user?.role === "admin";

    res.json(result.rows.map((row) => {
      const isOwnProfile = String(row.id) === ownParticipantId;
      if (isAdmin || isOwnProfile) return serializeParticipant(row, { isOwner: isOwnProfile });
      if (row.profile_public !== false) return serializePublicParticipant(row);
      return serializePrivateParticipant(row);
    }));
  } catch (error) {
    console.error("GET /participants privacy", error);
    res.status(500).json({ error: "Chargement des grimpeurs impossible" });
  }
}

/**
 * Remplace GET /realisations du serveur historique.
 *
 * Les réalisations constituent la progression personnelle : celles d'un profil
 * privé ne sont donc visibles que par leur propriétaire et les administrateurs.
 * L'analyse technique n'est volontairement pas incluse dans cette liste : elle
 * est chargée à la demande par GET /realisations/:id/technical-analysis.
 *
 * Sans paramètres, la réponse reste l'array historique complet. Avec `limit`
 * (1..200) et éventuellement `offset`, la même réponse array est paginée et
 * X-Has-More indique si une page suivante existe.
 */
export async function listRealisationsWithPrivacy(req, res) {
  let window;
  try {
    window = parseRealisationsWindow(req.query);
  } catch (error) {
    if (error instanceof RangeError) {
      return res.status(400).json({ error: error.message });
    }
    throw error;
  }

  try {
    const ownParticipantId = String(req.auth?.user?.participantId || "");
    const isAdmin = req.auth?.user?.role === "admin";
    const queryLimit = window.paginated ? window.limit + 1 : null;

    const result = await getPool().query(
      `
        select
          r.id,
          r.participant_id as "participantId",
          r.session_id as "sessionId",
          r.voie_id as "voieId",
          r.date_realisation as "dateRealisation",
          r.created_at as "createdAt",
          r.style_realisation as "styleRealisation",
          r.commentaire,
          r.cotation_proposee as "cotationProposee",
          r.nb_essais as "nbEssais",
          r.mode_realisation as "modeRealisation",
          r.rating,
          r.chute,
          r.assureur_id as "assureurId",
          r.video_urls as "videoUrls",
          (select count(*)::integer from realisation_kudos k where k.realisation_id = r.id) as "kudosCount",
          array(
            select k.participant_id::text
            from realisation_kudos k
            join participants donor on donor.id = k.participant_id
            where k.realisation_id = r.id
              and ($1::boolean = true or k.participant_id::text = $2 or coalesce(donor.profile_public, false) = true)
            order by k.created_at asc, k.participant_id asc
          ) as "kudosParticipantIds",
          exists(
            select 1 from realisation_kudos k
            where k.realisation_id = r.id and k.participant_id::text = $2
          ) as "kudosByMe"
        from realisations r
        left join participants p on p.id::text = r.participant_id::text
        where $1::boolean = true
           or r.participant_id::text = $2
           or coalesce(p.profile_public, false) = true
        order by r.date_realisation desc, r.created_at desc
        limit $3::integer
        offset $4::integer
      `,
      [isAdmin, ownParticipantId, queryLimit, window.offset],
    );

    if (!window.paginated) {
      return res.json(result.rows);
    }

    const hasMore = result.rows.length > window.limit;
    res.setHeader("X-Page-Limit", String(window.limit));
    res.setHeader("X-Page-Offset", String(window.offset));
    res.setHeader("X-Has-More", hasMore ? "true" : "false");
    return res.json(result.rows.slice(0, window.limit));
  } catch (error) {
    console.error("GET /realisations privacy", error);
    return res.status(500).json({ error: "Chargement des réalisations impossible" });
  }
}

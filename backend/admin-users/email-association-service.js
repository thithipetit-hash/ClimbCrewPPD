import bcrypt from "bcryptjs";
import { BCRYPT_ROUNDS } from "./config.js";
import { getPool } from "./database.js";
import { writeAccessLog } from "./access-log-service.js";
import { cleanEmail, isStrongPassword } from "./security.js";


const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PUBLIC_REQUEST_MESSAGE =
  "Si cette adresse peut être utilisée, la demande est enregistrée. Un administrateur devra associer le compte à une fiche grimpeur puis l’approuver.";

function validatePublicRequestIdentity({ prenom, nom, email }) {
  if (!prenom || !nom || !email) {
    return "Prénom, nom et email sont requis";
  }
  if (prenom.length > 120 || nom.length > 120) {
    return "Le prénom et le nom sont limités à 120 caractères";
  }
  if (email.length > 320 || !EMAIL_PATTERN.test(email)) {
    return "Adresse e-mail invalide";
  }
  return "";
}

function publicRequestResponse(res) {
  return res.json({ ok: true, message: PUBLIC_REQUEST_MESSAGE });
}

/**
 * Cherche une fiche grimpeur uniquement par l'adresse e-mail canonique.
 * Le prénom et le nom ne sont jamais utilisés comme clé automatique : ils sont
 * trop ambigus pour établir une relation d'identité entre un compte et une fiche.
 */
export async function findParticipantByEmailOnly(client, { email, userId = null }) {
  const normalizedEmail = cleanEmail(email);
  if (!normalizedEmail) {
    return { participantId: null, matchingKey: null, issue: "email_missing" };
  }

  const matches = await client.query(
    `
      select p.id,
             exists(
               select 1
               from users u
               where u.participant_id = p.id
                 and ($2::bigint is null or u.id <> $2::bigint)
             ) as already_linked
      from participants p
      where climbcrew_normalize_email(coalesce(nullif(trim(p.login_email), ''), nullif(trim(p.email), ''), ''))
            = climbcrew_normalize_email($1)
      order by p.id asc
      limit 3
    `,
    [normalizedEmail, userId],
  );

  if (matches.rowCount === 1 && !matches.rows[0].already_linked) {
    return {
      participantId: String(matches.rows[0].id),
      matchingKey: "email",
      issue: null,
    };
  }
  if (matches.rowCount > 1) {
    return { participantId: null, matchingKey: null, issue: "email_ambiguous" };
  }
  if (matches.rowCount === 1 && matches.rows[0].already_linked) {
    return { participantId: null, matchingKey: null, issue: "email_already_linked" };
  }
  return { participantId: null, matchingKey: null, issue: "email_not_found" };
}

/** Crée un compte en attente, sans association automatique ni confirmation par e-mail. */
export async function requestAccessByEmailOnly(req, res) {
  req.requestDiagnosticStage = "request_access.controller_entered";
  const prenom = String(req.body?.prenom || "").trim();
  const nom = String(req.body?.nom || "").trim();
  const email = cleanEmail(req.body?.email);
  const password = String(req.body?.password || "");
  const acceptTerms = Boolean(req.body?.acceptTerms);

  const identityError = validatePublicRequestIdentity({ prenom, nom, email });
  if (identityError) {
    req.requestDiagnosticStage = "request_access.identity_validation_failed";
    return res.status(400).json({ error: identityError });
  }
  if (!acceptTerms) {
    return res.status(400).json({ error: "Les conditions d’utilisation doivent être acceptées" });
  }
  if (!isStrongPassword(password)) {
    return res.status(400).json({
      error: "Le mot de passe doit contenir entre 8 caractères et 72 octets, dont 1 majuscule, 1 minuscule, 1 chiffre et 1 caractère spécial",
    });
  }

  let client = null;
  let stage = "database_connect";
  const setStage = (nextStage) => {
    stage = nextStage;
    req.requestDiagnosticStage = `request_access.${nextStage}`;
  };
  setStage(stage);
  let transactionStarted = false;
  let transactionCommitted = false;
  let userId = null;

  try {
    client = await getPool().connect();

    setStage("transaction_begin");
    await client.query("begin");
    transactionStarted = true;

    setStage("existing_account_lookup");
    const existing = await client.query(
      `select id from users where climbcrew_normalize_email(email) = climbcrew_normalize_email($1) limit 1`,
      [email],
    );
    if (existing.rowCount) {
      setStage("existing_account_rollback");
      await client.query("rollback");
      transactionStarted = false;
      userId = existing.rows[0].id;
      await writeAccessLog({
        userId,
        eventType: "request_access_existing_email",
        success: false,
        req,
        details: { reason: "existing_account" },
      });
      return publicRequestResponse(res);
    }

    // L’association reste une action explicite de l’administrateur.
    setStage("password_hash");
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    setStage("user_insert");
    const userResult = await client.query(
      `
        insert into users (
          participant_id, email, prenom, nom, password_hash,
          role, is_admin, status
        ) values (null, $1, $2, $3, $4, 'user', false, 'pending')
        returning *
      `,
      [email, prenom, nom, passwordHash],
    );
    const user = userResult.rows[0];
    userId = user.id;

    setStage("transaction_commit");
    await client.query("commit");
    transactionStarted = false;
    transactionCommitted = true;

    setStage("access_log_write");
    await writeAccessLog({
      userId: user.id,
      eventType: "request_access",
      req,
      details: {
        email,
        participantId: null,
        associationDeferredUntilAdminReview: true,
        requiresAdminApproval: true,
      },
    });

    return publicRequestResponse(res);
  } catch (error) {
    if (client && transactionStarted && !transactionCommitted) {
      try {
        await client.query("rollback");
        transactionStarted = false;
      } catch (rollbackError) {
        console.error("Rollback de création de compte impossible :", rollbackError);
      }
    }

    console.error("Création de compte impossible :", error);
    return res.status(500).json({ error: "Création de compte momentanément impossible" });
  } finally {
    client?.release();
  }
}


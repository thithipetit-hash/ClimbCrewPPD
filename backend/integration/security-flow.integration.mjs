import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import bcrypt from "bcryptjs";
import pg from "pg";
import { purgeExpiredSecurityData } from "../admin-users/security-retention-service.js";

const { Pool } = pg;
const PORT = Number(process.env.PORT || 3100);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) throw new Error("DATABASE_URL est requis pour le test d'intégration");

const pool = new Pool({ connectionString: DATABASE_URL });
const server = spawn(
  process.execPath,
  ["--import", "./deployment-bootstrap.js", "server.js"],
  {
    cwd: process.cwd(),
    // Les scénarios cumulés dépassent 30 écritures en une minute depuis le même client de test.
    env: { ...process.env, PRE_BODY_RATE_LIMIT_PER_MINUTE: "60" },
    stdio: "inherit",
  },
);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer() {
  for (let attempt = 1; attempt <= 60; attempt += 1) {
    try {
      const response = await fetch(`${BASE_URL}/health`);
      if (response.ok) return;
    } catch {
      // Le serveur n'écoute pas encore.
    }
    if (server.exitCode !== null) {
      throw new Error(`Le backend s'est arrêté avant le test (code ${server.exitCode})`);
    }
    await sleep(500);
  }
  throw new Error("Le backend d'intégration n'a pas démarré");
}

function sessionCookies(response) {
  const values = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [];
  if (!values.length) throw new Error("Cookies de session absents de la réponse de connexion");
  return values.map((value) => value.split(";", 1)[0]).join("; ");
}

function cookieValue(cookieHeader, name) {
  const entry = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : "";
}

async function jsonRequest(path, {
  method = "GET",
  body,
  cookies = "",
  csrf = "",
} = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (cookies) headers.Cookie = cookies;
  if (csrf) headers["X-CSRF-Token"] = csrf;
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  return { response, payload };
}

async function login(email, password) {
  const { response, payload } = await jsonRequest("/auth/login", {
    method: "POST",
    body: { email, password },
  });
  assert.equal(response.status, 200, `connexion impossible pour ${email}: ${JSON.stringify(payload)}`);
  const cookies = sessionCookies(response);
  const csrf = cookieValue(cookies, "climbcrew_csrf");
  assert.ok(csrf, "cookie CSRF absent après connexion");
  return { cookies, csrf, user: payload.user };
}

async function run() {
  await waitForServer();

  const adminEmail = process.env.FIRST_ADMIN_EMAIL;
  const adminPassword = process.env.FIRST_ADMIN_PASSWORD;
  const admin = await login(adminEmail, adminPassword);

  const memberEmail = `member-${Date.now()}@integration.test`;
  const createParticipant = await jsonRequest("/participants", {
    method: "POST",
    cookies: admin.cookies,
    csrf: admin.csrf,
    body: {
      nom: "Membre",
      prenom: "Integration",
      email: memberEmail,
      passport: "jaune",
      sexe: "f",
      cotisation: true,
      ffme: true,
      canEncadrer: false,
      canReferer: false,
      canAdmin: false,
      avatarId: "gecko",
      crestId: "cristal",
      profilePublic: false,
    },
  });
  assert.equal(createParticipant.response.status, 201, JSON.stringify(createParticipant.payload));
  const participantId = String(createParticipant.payload.id);

  const memberPassword = "Member_Integration1!";
  const memberHash = await bcrypt.hash(memberPassword, 10);
  await pool.query(
    `
      insert into users (
        participant_id, email, prenom, nom, password_hash,
        role, is_admin, status, approved_at, email_verified_at
      ) values ($1,$2,'Integration','Membre',$3,'user',false,'active',now(),now())
    `,
    [participantId, memberEmail, memberHash],
  );
  const member = await login(memberEmail, memberPassword);

  // Une vraie session sans fiche ne doit pas donner accès aux fichiers du club.
  const unlinkedEmail = `unlinked-${memberEmail}`;
  await pool.query(
    `insert into users (email, prenom, nom, password_hash, role, is_admin, status, approved_at, email_verified_at)
     values ($1, 'Integration', 'Sans fiche', $2, 'user', false, 'active', now(), now())`,
    [unlinkedEmail, memberHash],
  );
  const unlinked = await login(unlinkedEmail, memberPassword);
  for (const [filename, content, disposition] of [
    ["image.png", Buffer.from("89504e470d0a1a0a", "hex"), "inline"],
    ["document.pdf", Buffer.from("%PDF-1.4"), "attachment"],
    ["video.mp4", Buffer.from("00000018667479706d703432", "hex"), "attachment"],
  ]) {
    const upload = await fetch(`${BASE_URL}/chat/messages/attachment`, {
      method: "POST",
      headers: {
        Cookie: member.cookies,
        "X-CSRF-Token": member.csrf,
        "X-File-Name": filename,
        "Content-Type": "application/octet-stream",
      },
      body: content,
    });
    assert.equal(upload.status, 201);
    const { id } = await upload.json();
    const url = `${BASE_URL}/chat/messages/${id}/attachment`;
    const read = cookies => fetch(url, { headers: { Cookie: cookies } });
    assert.equal((await read("")).status, 401);
    assert.equal((await read(unlinked.cookies)).status, 403);
    assert.equal((await read(admin.cookies)).status, admin.user.participantId ? 200 : 403);
    const file = await read(member.cookies);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-disposition").split(";")[0], disposition);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), content);
  }

  // Existing active accounts missing an assignment must be recovered without
  // requiring an ascent or changing an already assigned team.
  await pool.query("delete from team_challenge_2027_members where participant_id = $1", [participantId]);
  await pool.query("select backfill_team_challenge_2027_members()");
  const assignedTeam = await pool.query("select team from team_challenge_2027_members where participant_id = $1", [participantId]);
  assert.equal(assignedTeam.rowCount, 1);
  await pool.query("select backfill_team_challenge_2027_members()");
  const unchangedTeam = await pool.query("select team from team_challenge_2027_members where participant_id = $1", [participantId]);
  assert.deepEqual(unchangedTeam.rows, assignedTeam.rows);

  const ownTeam = await jsonRequest(`/team-challenge-2027/members/${participantId}`, {
    cookies: member.cookies,
  });
  assert.equal(ownTeam.response.status, 200);
  assert.match(ownTeam.payload.name, /^(Monte tes pieds|Pousse sur tes jambes)$/);

  const otherViewerTeam = await jsonRequest(`/team-challenge-2027/members/${participantId}`, {
    cookies: admin.cookies,
  });
  assert.equal(otherViewerTeam.response.status, 200);
  assert.equal(otherViewerTeam.payload.name, null);

  const ownRanking = await jsonRequest("/team-challenge-2027", { cookies: member.cookies });
  assert.equal(ownRanking.response.status, 200);
  assert.equal(ownRanking.payload.teams.length, 2);
  assert.ok(ownRanking.payload.teams.some(team => team.members.some(entry => entry.id === participantId)));

  const publicRanking = await jsonRequest("/team-challenge-2027", { cookies: admin.cookies });
  assert.equal(publicRanking.response.status, 200);
  assert.ok(publicRanking.payload.teams.every(team => team.members.every(entry => entry.id !== participantId)));

  // Régression profil : une modification partielle ne doit jamais réinitialiser
  // un sexe ou une confidentialité déjà enregistrés.
  const patchProfile = await jsonRequest("/participants/me/profile", {
    method: "PATCH",
    cookies: member.cookies,
    csrf: member.csrf,
    body: { avatarId: "lynx" },
  });
  assert.equal(patchProfile.response.status, 200, JSON.stringify(patchProfile.payload));
  const persistedProfile = await pool.query(
    `select sexe, profile_public, avatar_id from participants where id = $1`,
    [participantId],
  );
  assert.equal(persistedProfile.rowCount, 1);
  assert.equal(persistedProfile.rows[0].sexe, "f", "le PATCH partiel a modifié le sexe");
  assert.equal(persistedProfile.rows[0].profile_public, false, "le PATCH partiel a rendu le profil public");
  assert.equal(persistedProfile.rows[0].avatar_id, "lynx", "le champ explicitement modifié n'a pas été persisté");

  const patchPhysical = async (body, status = 200) => {
    const result = await jsonRequest("/participants/me/profile", {
      method: "PATCH", cookies: member.cookies, csrf: member.csrf, body,
    });
    assert.equal(result.response.status, status, JSON.stringify(result.payload));
    return result.payload;
  };
  const readProfile = async (viewer) => {
    const result = await jsonRequest("/participants", { cookies: viewer.cookies });
    assert.equal(result.response.status, 200);
    return result.payload.find((row) => String(row.id) === String(participantId));
  };
  await pool.query("update participants set annee_naissance = 1990 where id = $1", [participantId]);
  assert.equal((await patchPhysical({ profilePublic: true, heightCm: 172 })).physicalProfilePublic, false);
  assert.equal((await readProfile(member)).heightCm, 172);
  await patchPhysical({ physicalProfilePublic: "false" }, 400);
  assert.equal("heightCm" in await readProfile(admin), false);
  assert.equal("heightCm" in await readProfile(unlinked), false);
  await patchPhysical({ physicalProfilePublic: true });
  await patchPhysical({ weightKg: 62 });
  assert.equal((await readProfile(unlinked)).weightKg, 62);
  await patchPhysical({ physicalProfilePublic: false });
  assert.equal("weightKg" in await readProfile(unlinked), false);
  await patchPhysical({ physicalProfilePublic: true });
  const adminEdit = async (profilePublic, anneeNaissance = 1990) => {
    const result = await jsonRequest(`/participants/${participantId}`, {
      method: "PUT", cookies: admin.cookies, csrf: admin.csrf,
      body: { ...createParticipant.payload, email: memberEmail, avatarId: "lynx", profilePublic, anneeNaissance },
    });
    assert.equal(result.response.status, 200, JSON.stringify(result.payload));
  };
  await adminEdit(true);
  assert.equal((await readProfile(unlinked)).heightCm, 172);
  await adminEdit(false);
  await adminEdit(true);
  assert.equal("heightCm" in await readProfile(unlinked), false, "le retour en public a réactivé le partage");
  await patchPhysical({ physicalProfilePublic: true });
  await adminEdit(true, new Date().getUTCFullYear() - 18);
  await adminEdit(true);
  assert.equal((await readProfile(member)).physicalProfilePublic, false);
  await patchPhysical({ physicalProfilePublic: true });
  assert.equal((await patchPhysical({ profilePublic: false })).physicalProfilePublic, false);
  assert.equal((await readProfile(member)).heightCm, 172);

  const sessionId = `closed-${Date.now()}`;
  const sessionPayload = {
    id: sessionId,
    date: "2026-08-24",
    slot: "soir",
    status: "fermee",
    encadrantId: null,
    referentId: null,
    participantIds: [],
  };
  const createSession = await jsonRequest(`/sessions/${sessionId}`, {
    method: "PUT",
    cookies: admin.cookies,
    csrf: admin.csrf,
    body: sessionPayload,
  });
  assert.equal(createSession.response.status, 200, JSON.stringify(createSession.payload));

  const closedJoin = await jsonRequest(`/sessions/${sessionId}`, {
    method: "PUT",
    cookies: member.cookies,
    csrf: member.csrf,
    body: { ...sessionPayload, participantIds: [participantId] },
  });
  assert.equal(closedJoin.response.status, 409, "une séance fermée a accepté une inscription directe API");
  const closedRows = await pool.query(
    `select 1 from session_participants where session_id = $1 and participant_id = $2`,
    [sessionId, participantId],
  );
  assert.equal(closedRows.rowCount, 0, "l'inscription refusée a malgré tout été persistée");

  // Régression planning : la liste Inscriptions permet à un membre connecté
  // d'inscrire un autre utilisateur sans lui accorder le droit de changer le type.
  const registrationTarget = await jsonRequest("/participants", {
    method: "POST",
    cookies: admin.cookies,
    csrf: admin.csrf,
    body: {
      nom: "Inscription",
      prenom: "Cible",
      email: `inscription-cible-${Date.now()}@integration.test`,
      passport: "vert",
      sexe: "",
      cotisation: true,
      ffme: false,
      canEncadrer: false,
      canReferer: false,
      canAdmin: false,
      avatarId: "gecko",
      crestId: "cristal",
      profilePublic: true,
    },
  });
  assert.equal(registrationTarget.response.status, 201, JSON.stringify(registrationTarget.payload));
  const registrationTargetId = String(registrationTarget.payload.id);
  const registrationSessionId = `registration-${Date.now()}`;
  const registrationSession = {
    id: registrationSessionId,
    date: "2026-08-26",
    slot: "soir",
    status: "libre",
    encadrantId: null,
    referentId: null,
    participantIds: [],
  };
  const registerOtherMember = await jsonRequest(
    `/sessions/${registrationSessionId}/participants/${registrationTargetId}`,
    {
      method: "POST",
      cookies: member.cookies,
      csrf: member.csrf,
      body: { session: registrationSession },
    },
  );
  assert.equal(
    registerOtherMember.response.status,
    200,
    JSON.stringify(registerOtherMember.payload),
  );
  assert.ok(registerOtherMember.payload.participantIds.includes(registrationTargetId));
  const persistedOtherRegistration = await pool.query(
    `select 1 from session_participants where session_id = $1 and participant_id = $2`,
    [registrationSessionId, registrationTargetId],
  );
  assert.equal(
    persistedOtherRegistration.rowCount,
    1,
    "l'inscription d'un autre utilisateur n'a pas été persistée",
  );

  const forbiddenTypeSessionId = `registration-type-${Date.now()}`;
  const forbiddenTypeChange = await jsonRequest(
    `/sessions/${forbiddenTypeSessionId}/participants/${registrationTargetId}`,
    {
      method: "POST",
      cookies: member.cookies,
      csrf: member.csrf,
      body: {
        session: {
          ...registrationSession,
          id: forbiddenTypeSessionId,
          status: "encadree",
        },
      },
    },
  );
  assert.equal(
    forbiddenTypeChange.response.status,
    403,
    "un membre standard a pu changer le type d'une séance lors d'une inscription",
  );

  // Régression planning : un encadrant doit pouvoir s'affecter lui-même et
  // l'affectation doit survivre à la relecture PostgreSQL.
  await pool.query(
    `update participants set can_encadrer = true where id = $1`,
    [participantId],
  );
  const selfAssignEncadrant = await jsonRequest(`/sessions/${sessionId}`, {
    method: "PUT",
    cookies: member.cookies,
    csrf: member.csrf,
    body: {
      ...sessionPayload,
      status: "encadree",
      encadrantId: participantId,
    },
  });
  assert.equal(
    selfAssignEncadrant.response.status,
    200,
    JSON.stringify(selfAssignEncadrant.payload),
  );
  assert.equal(String(selfAssignEncadrant.payload.encadrantId), participantId);
  const persistedEncadrant = await pool.query(
    `select encadrant_id from sessions where id = $1`,
    [sessionId],
  );
  assert.equal(
    String(persistedEncadrant.rows[0].encadrant_id),
    participantId,
    "l'auto-affectation de l'encadrant n'a pas été persistée",
  );
  // Régression planning : un référent qualifié doit pouvoir s’affecter lui-même,
  // y compris lors du passage d’une séance encadrée à une séance libre.
  await pool.query(
    `update participants set can_referer = true where id = $1`,
    [participantId],
  );
  const selfAssignReferent = await jsonRequest(`/sessions/${sessionId}`, {
    method: "PUT",
    cookies: member.cookies,
    csrf: member.csrf,
    body: {
      ...sessionPayload,
      status: "libre",
      encadrantId: null,
      referentId: participantId,
    },
  });
  assert.equal(
    selfAssignReferent.response.status,
    200,
    JSON.stringify(selfAssignReferent.payload),
  );
  assert.equal(String(selfAssignReferent.payload.referentId), participantId);
  assert.equal(selfAssignReferent.payload.encadrantId, null);
  const persistedReferent = await pool.query(
    `select encadrant_id, referent_id from sessions where id = $1`,
    [sessionId],
  );
  assert.equal(persistedReferent.rows[0].encadrant_id, null);
  assert.equal(
    String(persistedReferent.rows[0].referent_id),
    participantId,
    "l'auto-affectation du référent n'a pas été persistée",
  );

  // La gestion d'une séance appartient aux encadrants/référents. Une personne
  // habilitée peut sélectionner dans la liste un autre responsable qualifié.
  const supervisorTarget = await jsonRequest("/participants", {
    method: "POST",
    cookies: admin.cookies,
    csrf: admin.csrf,
    body: {
      nom: "Responsable",
      prenom: "Cible",
      email: `responsable-cible-${Date.now()}@integration.test`,
      passport: "vert",
      sexe: "",
      cotisation: true,
      ffme: false,
      canEncadrer: true,
      canReferer: true,
      canAdmin: false,
      avatarId: "gecko",
      crestId: "cristal",
      profilePublic: true,
    },
  });
  assert.equal(supervisorTarget.response.status, 201, JSON.stringify(supervisorTarget.payload));
  const supervisorTargetId = String(supervisorTarget.payload.id);

  await pool.query(
    `update participants set can_encadrer = false, can_referer = true where id = $1`,
    [participantId],
  );
  const referentChangesToEncadree = await jsonRequest(`/sessions/${sessionId}`, {
    method: "PUT",
    cookies: member.cookies,
    csrf: member.csrf,
    body: {
      ...sessionPayload,
      status: "encadree",
      encadrantId: supervisorTargetId,
      referentId: null,
    },
  });
  assert.equal(
    referentChangesToEncadree.response.status,
    200,
    JSON.stringify(referentChangesToEncadree.payload),
  );
  assert.equal(String(referentChangesToEncadree.payload.encadrantId), supervisorTargetId);
  assert.equal(referentChangesToEncadree.payload.referentId, null);

  const targetAsReferent = await jsonRequest(`/sessions/${sessionId}`, {
    method: "PUT",
    cookies: member.cookies,
    csrf: member.csrf,
    body: {
      ...sessionPayload,
      status: "libre",
      encadrantId: null,
      referentId: supervisorTargetId,
    },
  });
  assert.equal(targetAsReferent.response.status, 200, JSON.stringify(targetAsReferent.payload));
  assert.equal(String(targetAsReferent.payload.referentId), supervisorTargetId);

  const unqualifiedTarget = await jsonRequest("/participants", {
    method: "POST",
    cookies: admin.cookies,
    csrf: admin.csrf,
    body: {
      nom: "Responsable",
      prenom: "NonQualifie",
      email: `responsable-non-qualifie-${Date.now()}@integration.test`,
      passport: "vert",
      sexe: "",
      cotisation: true,
      ffme: false,
      canEncadrer: false,
      canReferer: false,
      canAdmin: false,
      avatarId: "gecko",
      crestId: "cristal",
      profilePublic: true,
    },
  });
  assert.equal(unqualifiedTarget.response.status, 201, JSON.stringify(unqualifiedTarget.payload));
  const invalidSupervisor = await jsonRequest(`/sessions/${sessionId}`, {
    method: "PUT",
    cookies: member.cookies,
    csrf: member.csrf,
    body: {
      ...sessionPayload,
      status: "libre",
      encadrantId: null,
      referentId: String(unqualifiedTarget.payload.id),
    },
  });
  assert.equal(invalidSupervisor.response.status, 400);
  assert.match(String(invalidSupervisor.payload?.error || ""), /pas habilité comme référent/i);

  const unverifiedEmail = `unverified-${Date.now()}@integration.test`;
  const requestAccess = await jsonRequest("/auth/request-access", {
    method: "POST",
    body: {
      prenom: "Non",
      nom: "Verifie",
      email: unverifiedEmail,
      password: "Unverified_Test1!",
      acceptTerms: true,
    },
  });
  assert.equal(requestAccess.response.status, 200, JSON.stringify(requestAccess.payload));
  const pendingUser = await pool.query(
    `select id, participant_id, status, email_verified_at from users where lower(email) = lower($1)`,
    [unverifiedEmail],
  );
  assert.equal(pendingUser.rowCount, 1);
  assert.equal(pendingUser.rows[0].status, "pending");
  assert.equal(pendingUser.rows[0].email_verified_at, null);
  assert.equal(pendingUser.rows[0].participant_id, null, "une fiche a été associée lors de la demande");
  const prematureParticipant = await pool.query(
    `select id from participants where lower(trim(coalesce(login_email, email, ''))) = lower($1)`,
    [unverifiedEmail],
  );
  assert.equal(prematureParticipant.rowCount, 0, "une fiche participant a été créée lors de la demande");

  const associationTargetEmail = `association-target-${Date.now()}@integration.test`;
  const associationTarget = await jsonRequest("/participants", {
    method: "POST",
    cookies: admin.cookies,
    csrf: admin.csrf,
    body: {
      nom: "Association",
      prenom: "Cible",
      email: associationTargetEmail,
      passport: "jaune",
      sexe: "",
      cotisation: false,
      ffme: false,
      canEncadrer: false,
      canReferer: false,
      canAdmin: false,
      avatarId: "gecko",
      crestId: "cristal",
      profilePublic: true,
    },
  });
  assert.equal(associationTarget.response.status, 201, JSON.stringify(associationTarget.payload));
  const associationTargetId = String(associationTarget.payload.id);

  const beforeAssociation = await jsonRequest(`/admin/auth/users/${pendingUser.rows[0].id}/approve`, {
    method: "POST", cookies: admin.cookies, csrf: admin.csrf,
  });
  assert.equal(beforeAssociation.response.status, 409);
  const tokens = await pool.query("select id from email_verification_tokens where user_id = $1", [pendingUser.rows[0].id]);
  assert.equal(tokens.rowCount, 0);
  const manualAssociation = await jsonRequest(`/admin/auth/users/${pendingUser.rows[0].id}/participant`, {
    method: "PUT", cookies: admin.cookies, csrf: admin.csrf,
    body: { participantId: associationTargetId },
  });
  assert.equal(manualAssociation.response.status, 200, JSON.stringify(manualAssociation.payload));

  const persistedAssociation = await pool.query(
    `
      select u.participant_id, u.email_verified_at, p.email, p.login_email
      from users u
      join participants p on p.id = u.participant_id
      where u.id = $1
    `,
    [pendingUser.rows[0].id],
  );
  assert.equal(String(persistedAssociation.rows[0].participant_id), associationTargetId);
  assert.equal(persistedAssociation.rows[0].email_verified_at, null);
  assert.equal(persistedAssociation.rows[0].email, unverifiedEmail);
  assert.equal(persistedAssociation.rows[0].login_email, unverifiedEmail);

  const approvePendingAccount = await jsonRequest(`/admin/auth/users/${pendingUser.rows[0].id}/approve`, {
    method: "POST",
    cookies: admin.cookies,
    csrf: admin.csrf,
  });
  assert.equal(approvePendingAccount.response.status, 200, JSON.stringify(approvePendingAccount.payload));
  const activatedAccount = await pool.query(
    `select status, participant_id from users where id = $1`,
    [pendingUser.rows[0].id],
  );
  assert.equal(activatedAccount.rows[0].status, "active");
  assert.equal(String(activatedAccount.rows[0].participant_id), associationTargetId);

  const fixtureTimestamp = Date.now();
  const oldTimestamp = new Date(fixtureTimestamp - 90 * 24 * 60 * 60 * 1000);
  const historicalPasswordHash = await bcrypt.hash("Historical_Integration1!", 10);
  const historicalPendingAccounts = [];
  let expiredVerificationTokenId;
  for (const withExpiredToken of [true, false]) {
    const email = `historical-${withExpiredToken ? "with-token" : "no-token"}-${fixtureTimestamp}@integration.test`;
    const { rows: [participant] } = await pool.query(
      `
        insert into participants (
          nom, prenom, email, login_email, passport, cotisation, ffme,
          can_encadrer, can_referer, can_admin, avatar_id, crest_id,
          profile_public, custom_avatar_image, created_at
        ) values ('Historique','Auto',$1,$1,'sans',false,false,false,false,false,'gecko','cristal',true,'',$2)
        returning id
      `,
      [email, oldTimestamp],
    );
    const { rows: [user] } = await pool.query(
      `
        insert into users (
          participant_id, email, prenom, nom, password_hash,
          role, is_admin, status, created_at
        ) values ($1,$2,'Auto','Historique',$3,'user',false,'pending',$4)
        returning id
      `,
      [participant.id, email, historicalPasswordHash, oldTimestamp],
    );
    historicalPendingAccounts.push({ userId: user.id, participantId: participant.id });
    if (withExpiredToken) {
      const { rows: [token] } = await pool.query(
        `insert into email_verification_tokens (user_id, token_hash, created_at, expires_at)
         values ($1, $2, $3, $3::timestamptz + interval '7 days')
         returning id`,
        [user.id, `old-verification-token-${fixtureTimestamp}`, oldTimestamp],
      );
      expiredVerificationTokenId = token.id;
    }
  }

  const { rows: [expiredSession] } = await pool.query(
    `insert into user_sessions (user_id, token_hash, created_at, expires_at, revoked_at)
     values ((select id from users where lower(email)=lower($1)), $2, $3, $3::timestamptz + interval '7 days', null)
     returning id`,
    [memberEmail, `old-session-${fixtureTimestamp}`, oldTimestamp],
  );

  const purge = await purgeExpiredSecurityData({
    pool,
    config: {
      tokenDays: 7,
      sessionDays: 30,
    },
  });
  assert.ok(purge.deletedEmailVerificationTokens >= 1, "le jeton de vérification expiré n'a pas été purgé");
  assert.ok(purge.deletedSessions >= 1, "la session expirée ancienne n'a pas été purgée");

  for (const { userId, participantId } of historicalPendingAccounts) {
    const retainedAccount = await pool.query(
      `select u.status, u.email_verified_at, u.approved_at, p.id as participant_id
       from users u
       join participants p on p.id = u.participant_id
       where u.id = $1`,
      [userId],
    );
    assert.deepEqual(retainedAccount.rows, [{
      status: "pending",
      email_verified_at: null,
      approved_at: null,
      participant_id: participantId,
    }]);
  }
  const verificationTokenAfter = await pool.query(
    "select id from email_verification_tokens where id = $1", [expiredVerificationTokenId],
  );
  const expiredSessionAfter = await pool.query("select id from user_sessions where id = $1", [expiredSession.id]);
  assert.equal(verificationTokenAfter.rowCount, 0);
  assert.equal(expiredSessionAfter.rowCount, 0);
  const secondSession = await login(memberEmail, memberPassword);
  const postAccount = (path, body) => jsonRequest(path, {
    method: "POST", cookies: member.cookies, csrf: member.csrf, body,
  });
  const newPassword = "Updated_Integration2!";
  const changePassword = currentPassword =>
    postAccount("/auth/change-password", { currentPassword, newPassword });
  const changeEmail = (currentPassword, newEmail) =>
    postAccount("/auth/change-email/request", { currentPassword, newEmail });

  assert.equal((await changePassword("incorrect")).response.status, 401);
  assert.equal((await changePassword(memberPassword)).response.status, 200);
  const current = await jsonRequest("/auth/me", { cookies: member.cookies });
  assert.equal(current.response.status, 200);
  assert.doesNotMatch(JSON.stringify(current.payload), /password_hash|passwordHash|\$2[aby]\$/);
  assert.equal((await jsonRequest("/auth/me", { cookies: secondSession.cookies })).response.status, 401);
  const oldLogin = await jsonRequest("/auth/login", {
    method: "POST", body: { email: memberEmail, password: memberPassword },
  });
  assert.equal(oldLogin.response.status, 401);
  await login(memberEmail, newPassword);

  const newEmail = `new-${memberEmail}`;
  assert.equal((await changeEmail(memberPassword, newEmail)).response.status, 401);
  assert.equal((await changeEmail(newPassword, adminEmail)).response.status, 409);
  const requested = await changeEmail(newPassword, newEmail);
  assert.equal(requested.response.status, 200);
  assert.equal(requested.payload.pendingEmail, newEmail);
  const pending = await pool.query("select pending_email from users where email = $1", [memberEmail]);
  assert.equal(pending.rows[0].pending_email, newEmail);

  console.log("Intégration sécurité ClimbCrew : OK");
}

try {
  await run();
} finally {
  server.kill("SIGTERM");
  await pool.end().catch(() => undefined);
}

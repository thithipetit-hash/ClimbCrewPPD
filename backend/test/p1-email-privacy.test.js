import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  serializeParticipant,
  serializePublicParticipant,
  serializePrivateParticipant,
} from "../admin-users/participant-privacy-service.js";

const participantRow = {
  id: 42,
  nom: "Martin",
  prenom: "Alice",
  email: "ancienne@example.test",
  login_email: "alice@example.test",
  passport: "vert",
  sexe: "f",
  cotisation: true,
  ffme: true,
  can_encadrer: true,
  can_referer: true,
  can_admin: true,
  avatar_id: "lynx",
  crest_id: "flamme",
  profile_public: true,
  custom_avatar_image: "data:image/webp;base64,SECRET",
};

test("la vue complète utilise login_email et remplace le Base64 par un marqueur", () => {
  const participant = serializeParticipant(participantRow);
  assert.equal(participant.email, "alice@example.test");
  assert.equal(participant.avatarId, "lynx");
  assert.equal(participant.hasCustomAvatar, true);
  assert.equal(participant.customAvatarImage, "remote");
  assert.equal(participant.customAvatarImage.includes("base64"), false);
  assert.equal(participant.cotisation, true);
  assert.equal(participant.ffme, true);
  assert.equal(participant.canAdmin, true);
});

test("l'année de naissance reste privée et seule la catégorie FFME est diffusée", () => {
  const birthYear = new Date().getUTCFullYear() - 41;
  const row = { ...participantRow, annee_naissance: birthYear };
  const complete = serializeParticipant(row);
  const publicProfile = serializePublicParticipant(row);
  const privateProfile = serializePrivateParticipant({ ...row, profile_public: false });
  assert.equal(complete.anneeNaissance, birthYear);
  assert.equal(complete.categorieFfme, "Vétéran 1");
  assert.equal(publicProfile.categorieFfme, "Vétéran 1");
  assert.equal(Object.hasOwn(publicProfile, "anneeNaissance"), false);
  assert.equal(Object.hasOwn(privateProfile, "anneeNaissance"), false);
  assert.equal(Object.hasOwn(privateProfile, "categorieFfme"), false);
});

test("la vue publique signale l avatar sans divulguer son Base64", () => {
  const participant = serializePublicParticipant(participantRow);
  assert.equal(participant.id, "42");
  assert.equal(participant.passport, "vert");
  assert.equal(participant.cotisation, true);
  assert.equal(participant.ffme, true);
  assert.equal(participant.avatarId, "lynx");
  assert.equal(participant.crestId, "flamme");
  assert.equal(participant.hasCustomAvatar, true);
  assert.equal(participant.customAvatarImage, "remote");
  assert.equal(participant.profilePublic, true);
  assert.equal(participant.email, "");
  assert.equal(participant.canAdmin, false);
});

test("la vue privée conserve les données club mais masque aussi l avatar personnalisé", () => {
  const participant = serializePrivateParticipant({ ...participantRow, profile_public: false });
  assert.equal(participant.id, "42");
  assert.equal(participant.nom, "Martin");
  assert.equal(participant.prenom, "Alice");
  assert.equal(participant.passport, "vert");
  assert.equal(participant.cotisation, true);
  assert.equal(participant.ffme, true);
  assert.equal(participant.canEncadrer, true);
  assert.equal(participant.canReferer, true);
  assert.equal(participant.email, "");
  assert.equal(participant.sexe, "");
  assert.equal(participant.canAdmin, false);
  assert.equal(participant.avatarId, "gecko");
  assert.equal(participant.crestId, "cristal");
  assert.equal(participant.hasCustomAvatar, false);
  assert.equal(participant.customAvatarImage, "");
  assert.equal(participant.profilePublic, false);
});

test("la migration reprend l'ancien email et synchronise les deux colonnes", async () => {
  const source = await readFile(new URL("../database/migrations/007_runtime_schema_consolidation.sql", import.meta.url), "utf8");
  assert.match(source, /drop index if exists uq_participants_login_email_normalized/);
  assert.match(source, /set login_email = nullif\(email, ''\)/);
  assert.match(source, /create or replace function climbcrew_sync_participant_email\(\)/);
  assert.match(source, /before insert or update of email, login_email on participants/);
  assert.match(source, /email = lower\(trim\(u\.email\)\)/);
  assert.match(source, /login_email = lower\(trim\(u\.email\)\)/);
});

test("les lectures participants et réalisations utilisent les contrôleurs de confidentialité", async () => {
  const routes = await readFile(new URL("../admin-users/explicit-routes.js", import.meta.url), "utf8");
  const privacy = await readFile(new URL("../admin-users/participant-privacy-service.js", import.meta.url), "utf8");
  assert.match(routes, /app\.get\("\/participants", requireAuth, listParticipantsWithPrivacy\)/);
  assert.match(routes, /app\.get\("\/participants\/:id\/avatar", requireAuth, getParticipantCustomAvatar\)/);
  assert.match(routes, /app\.get\("\/realisations", requireAuth, listRealisationsWithPrivacy\)/);
  assert.match(privacy, /serializePublicParticipant/);
  assert.match(privacy, /cotisation: Boolean\(row\.cotisation\)/);
  assert.match(privacy, /ffme: Boolean\(row\.ffme\)/);
  assert.match(privacy, /has_custom_avatar/);
  assert.doesNotMatch(privacy, /profile_public, custom_avatar_image\s+from participants/);
  assert.match(privacy, /r\.participant_id::text = \$2/);
  assert.match(privacy, /p\.id::text = r\.participant_id::text/);
  assert.match(privacy, /coalesce\(p\.profile_public, false\) = true/);
});

test("les mesures restent privées sans consentement explicite et majorité certaine", () => {
  const adult = { ...participantRow, profile_public: true, annee_naissance: 1990, height_cm: 172, weight_kg: 62 };
  const shared = { ...adult, physical_profile_public: true };
  for (const view of [serializePublicParticipant, serializeParticipant]) {
    for (const row of [adult, { ...shared, profile_public: false }, { ...shared, annee_naissance: null },
      { ...shared, annee_naissance: new Date().getUTCFullYear() - 18 }, { ...shared, physical_profile_public: "true" }]) {
      assert.equal(view(row).physicalProfilePublic, false);
      assert.equal("heightCm" in view(row), false);
      assert.equal("weightKg" in view(row), false);
    }
    assert.equal(view(shared).heightCm, 172);
    assert.equal(view(shared).physicalProfilePublic, true);
  }
  assert.equal(serializeParticipant(adult, { isOwner: true }).weightKg, 62);
  assert.equal("heightCm" in serializePrivateParticipant(shared), false);
});

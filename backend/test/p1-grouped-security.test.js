import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { assertActiveAdminCanBeRemoved } from "../admin-users/active-admin-invariant.js";
import {
  VIDEO_UPLOAD_OWNER_PENDING_MAX_BYTES,
  storeVideoUploadChunk,
} from "../video-upload-policy.js";

test("l'invariant du dernier admin prend un verrou transactionnel partagé", async () => {
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(String(sql).replace(/\s+/g, " ").trim());
      if (/from users/i.test(String(sql))) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [{}] };
    },
  };

  await assert.rejects(
    assertActiveAdminCanBeRemoved(
      client,
      { id: 7, status: "active", role: "user", is_admin: true },
      "dernier admin",
    ),
    { status: 409, message: "dernier admin" },
  );
  assert.match(queries[0], /pg_advisory_xact_lock/);
  assert.match(queries[1], /role = 'admin' or is_admin = true/);
});

test("le quota vidéo agrégé est vérifié sous verrou avant insertion", async () => {
  const queries = [];
  const client = {
    async query(sql) {
      const text = String(sql).replace(/\s+/g, " ").trim();
      queries.push(text);
      if (/as owner_bytes/i.test(text)) {
        return {
          rowCount: 1,
          rows: [{ owner_bytes: VIDEO_UPLOAD_OWNER_PENDING_MAX_BYTES, global_bytes: 0, replaced_bytes: 0 }],
        };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const pool = { async connect() { return client; } };

  await assert.rejects(
    storeVideoUploadChunk(pool, {
      ownerKey: "42",
      uploadId: "upload-12345678",
      partNumber: 0,
      realisationId: "real-1",
      routeId: "route-1",
      fileName: "video.mp4",
      mimeType: "video/mp4",
      totalParts: 1,
      totalBytes: 1,
      content: Buffer.from([1]),
    }),
    { status: 429 },
  );
  assert.match(queries[1], /pg_advisory_xact_lock/);
  assert.equal(queries.some((query) => query.startsWith("insert into route_video_upload_chunks")), false);
  assert.equal(queries.at(-1), "rollback");
});

test("chat, Kudos et statistiques appliquent la visibilité des profils aux historiques", async () => {
  const [chat, service, routes, privacy] = await Promise.all([
    readFile(new URL("../chat-routes.js", import.meta.url), "utf8"),
    readFile(new URL("../realisation-kudo-service.js", import.meta.url), "utf8"),
    readFile(new URL("../realisation-kudo-routes.js", import.meta.url), "utf8"),
    readFile(new URL("../participant-resource-privacy.js", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /chatMessageVisibilitySql\("parent"\)/);
  assert.match(chat, /readVisibleChatMessage/);
  assert.match(privacy, /profile_public/);
  assert.match(service, /readVisibleRealisation/);
  assert.match(service, /left join participants p/);
  assert.match(routes, /coalesce\(p\.profile_public, false\) = true/);
  assert.match(routes, /left join participants owner/);
});

test("la restauration exige une réauthentification sans exposer de secret", async () => {
  const [routes, ui] = await Promise.all([
    readFile(new URL("../backup-routes.js", import.meta.url), "utf8"),
    readFile(new URL("../../frontend/src/pages/Logs.jsx", import.meta.url), "utf8"),
  ]);
  assert.match(routes, /bcrypt\.compare\(password, result\.rows\[0\]\.password_hash\)/);
  assert.match(routes, /Mot de passe administrateur incorrect/);
  assert.match(ui, /currentPassword/);
  assert.match(ui, /JSON\.stringify\(\{ confirm: "RESTAURER", currentPassword \}\)/);
});

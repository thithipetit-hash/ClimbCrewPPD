import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { installChatRoutes } from "../chat-routes.js";

test("le chat réserve l'affichage direct aux signatures d'images autorisées", async (t) => {
  const app = express();
  const auth = (req, res, next) => {
    req.auth = { user: { participantId: "p1" } };
    next();
  };
  let content;
  let storedType;
  const pool = {
    async query(sql, values) {
      if (sql.includes("insert into chat_messages")) {
        storedType = values[3];
        content = values[5];
        return { rows: [{ id: 1 }] };
      }
      return { rows: [{ attachment_name: "été.png", attachment_mime_type: "image/png", attachment_content: content }] };
    },
  };
  installChatRoutes(app, { requireAuth: auth, requireAdmin: auth, pool });
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/chat/messages`;
  for (const [body, type, disposition] of [
    [Buffer.from("<svg/>"), "application/octet-stream", "attachment"],
    [Buffer.from("<html></html>"), "application/octet-stream", "attachment"],
    [Buffer.from("89504e470d0a1a0a", "hex"), "image/png", "inline"],
  ]) {
    const upload = await fetch(base + "/attachment", { method: "POST", body, headers: { "Content-Type": "image/jpeg" } });
    assert.ok(upload.ok);
    assert.equal(storedType, type);
    const response = await fetch(base + "/1/attachment");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), type);
    assert.equal(response.headers.get("content-disposition").split(";")[0], disposition);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(response.headers.get("content-security-policy"), /sandbox/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), body);
  }
});

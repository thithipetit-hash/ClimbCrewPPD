import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("la navigation autonome ignore la page HTTP périmée et utilise la fiche locale sans réseau", async () => {
  const source = await readFile(new URL("../public/competences-sw.js", import.meta.url), "utf8");
  const listeners = {};
  const origin = "https://club.test";
  const local = new Response("bibliothèque locale");
  const online = new Response("application en ligne");
  let connected = true;
  vm.runInNewContext(source, {
    URL, Response,
    self: { location: { origin }, addEventListener(type, handler) { listeners[type] = handler; } },
    caches: { open: async () => ({ match: async path => path === "/competences-offline.html" ? local : undefined }) },
    fetch: async (request, options) => {
      if (connected) return online;
      if (options?.cache !== "no-store") return new Response("ancienne page HTTP");
      throw new TypeError("hors connexion");
    },
  });
  function navigate() {
    let result;
    listeners.fetch({
      request: { method: "GET", mode: "navigate", url: origin + "/competences/hors-ligne" },
      respondWith(response) { result = response; },
    });
    return result;
  }
  assert.equal(await navigate(), online);
  connected = false;
  assert.equal(await (await navigate()).text(), "bibliothèque locale");
});

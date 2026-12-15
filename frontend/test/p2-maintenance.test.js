import assert from "node:assert/strict";
import test from "node:test";
import { parseVideoUrls, isLocalVideoUrl, localVideoId, downloadableVideoUrl } from "../src/lib/route-video-urls.js";
import { sortParticipantsForProfile, sortRealisationsForDisplay } from "../src/lib/profile-display-sort.js";

test("route video URLs: normalize lines and preserve insertion order", () => {
  assert.deepEqual(parseVideoUrls(" a \r\n b\na\n "), ["a", "b"]);
  assert.deepEqual(parseVideoUrls(null), []);
});
test("route video URLs: identify local resources and decode safely", () => {
  assert.equal(isLocalVideoUrl("/routes/r/videos/v"), true);
  assert.equal(isLocalVideoUrl("https://example.test/routes/r/videos/v"), false);
  assert.equal(localVideoId("/routes/r/videos/a%20b"), "a b");
  assert.equal(localVideoId("/routes/r/videos/%"), "%");
  assert.equal(localVideoId("bad"), "");
  assert.equal(downloadableVideoUrl("/routes/r/videos/v"), "/routes/r/videos/v?download=1");
  assert.equal(downloadableVideoUrl("https://example.test/v"), "https://example.test/v");
});
test("profile sorting keeps the selected participant first without mutating input", () => {
  const people = [{id:"1",prenom:"A",nom:"A"},{id:"2",prenom:"B",nom:"B"}];
  assert.deepEqual(sortParticipantsForProfile(people,"2").map(p=>p.id), ["2","1"]);
  assert.deepEqual(people.map(p=>p.id), ["1","2"]);
});
test("profile date sorting keeps newest ascents first without mutating input", () => {
  const rows = [{id:"old",dateRealisation:"2026-01-01"},{id:"new",dateRealisation:"2026-01-02"}];
  assert.deepEqual(sortRealisationsForDisplay(rows,{},"date").map(r=>r.id), ["new","old"]);
  assert.deepEqual(rows.map(r=>r.id), ["old","new"]);
});

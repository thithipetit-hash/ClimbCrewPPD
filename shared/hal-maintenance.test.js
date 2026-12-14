import assert from "node:assert/strict";
import test from "node:test";
import { formatPassportLabel } from "./passports.js";
import { getDefaultSessionStatus } from "./session-default-status.js";
import { getSessionAttendanceIds } from "./session-rules.js";
import { filterCprRealisations, calculateCpr } from "./cpr.js";
import { getCookie } from "../backend/security/runtime-helpers.js";
import { buildCsv } from "../frontend/src/lib/csv.js";


import { rankCprProgress } from "./monthly-cpr.js";
import { compactUserDataColumnWidth as hal_own_lookup_9a347b74dcd18e } from "../frontend/src/lib/user-data-management.js";
import * as halDomain from "../frontend/src/lib/domain.js";
import * as halDomainStats from "../frontend/src/lib/domain-statistics.js";
import * as halDomainFormat from "../frontend/src/lib/domain-format.js";
import * as halValidation from "../backend/validation.js";
import * as halValidationPrimitives from "../backend/validation-primitives.js";
import * as halVideoGeometry from "../frontend/src/lib/video-pose-geometry.js";
import * as halVideo from "../frontend/src/lib/mediapipe-video-analysis.js";
import * as halSession from "../backend/admin-users/session-authorization-service.js";
import * as halSessionPolicy from "../backend/admin-users/session-mutation-policy.js";
import * as halBackup from "../backend/backup-service.js";
import * as halBackupNames from "../backend/backup-filenames.js";
import * as halChat from "../backend/chat-routes.js";
import * as halChatHelpers from "../backend/chat-message-helpers.js";
import * as halRealisationInputs from "../backend/realisation-input-helpers.js";
import * as halAccountEmail from "../backend/admin-users/account-email-helpers.js";

test("passport: unknown and inherited keys remain text", () => {
  for (const value of ["constructor", "__proto__", "toString", "inconnu"]) {
    assert.equal(formatPassportLabel(value), value);
  }
  assert.equal(formatPassportLabel("jaune"), "Jaune");
  assert.equal(formatPassportLabel(null), "Gris clair");
});

test("session: impossible dates never become supervised slots", () => {
  assert.equal(getDefaultSessionStatus("2026-02-31", "midi"), "libre");
  assert.equal(getDefaultSessionStatus("2026-04-31", "midi"), "libre");
  assert.equal(getDefaultSessionStatus(null, "midi"), "libre");
  assert.equal(getDefaultSessionStatus("2026-09-01", "midi"), "encadree");
  assert.equal(getDefaultSessionStatus("2026-09-03", "midi"), "encadree");
  assert.equal(getDefaultSessionStatus("2026-09-03", "soir"), "libre");
});

test("attendance: preserve order, deduplicate and add only matching supervisor", () => {
  assert.deepEqual(getSessionAttendanceIds({status:"encadree",participantIds:[2,1,2,null],encadrant_id:3,referentId:"r"}), ["2","1","3"]);
  assert.deepEqual(getSessionAttendanceIds({status:"libre",participantIds:["r","p"],referentId:"r",encadrantId:"e"}), ["r","p"]);
  assert.deepEqual(getSessionAttendanceIds(null), []);
});

test("CPR: absent realisations yield an empty result", () => {
  for (const realisations of [null, undefined, {}]) {
    assert.deepEqual(filterCprRealisations(realisations), []);
    assert.deepEqual(calculateCpr({realisations,routesById:{},grades:["4a"],isSuccessful:()=>true}), {currentGrade:null,averageIndex:null,timeline:[]});
  }
  const valid = [];
  assert.equal(filterCprRealisations(valid), valid);
});

test("cookies: unknown names must not resolve inherited properties", () => {
  const request = {headers:{cookie:"session=abc; empty="}};
  assert.equal(getCookie(request,"constructor"), "");
  assert.equal(getCookie(request,"__proto__"), "");
  assert.equal(getCookie(request,"session"), "abc");
  assert.equal(getCookie(request,"empty"), "");
});

test("CSV: neutralize formula markers following leading whitespace", () => {
  for (const value of ["\t=1+1", "\r=1+1", "\n=1+1", "  +1+1", " -1", " @SUM(A1)", "=1+1"]) {
    assert.equal(buildCsv(["cell"], [[value]]), "\uFEFF\"cell\"\r\n\"'" + value + "\"");
  }
  assert.equal(buildCsv(["cell"], [["  plain text"]]), "\uFEFF\"cell\"\r\n\"  plain text\"");
});

test("CPR: canonical dates break score ties and keep one ascent per route", () => {
  const result = calculateCpr({
    realisations: [
      {id:"old",voieId:"v1",dateRealisation:"2026-11-18"},
      {id:"new",voieId:"v1",dateRealisation:"2026-11-19"},
      {id:"other",voieId:"v2",dateRealisation:"2026-11-20"},
    ],
    routesById:{v1:{cotationReference:"5a"},v2:{cotationReference:"5a"}},
    grades:["4a","5a"],isSuccessful:()=>true,
    now:Date.parse("2026-12-01"),maxRealisations:2,
  });
  assert.deepEqual(result.timeline.map(item=>item.id),["other","new"]);
  assert.equal(result.averageIndex,1);
});

test("CPR: malformed rows cannot break an otherwise valid collection", () => {
  const valid = {id:"ok",voieId:"v1",dateRealisation:"2026-11-20",createdAt:"2026-11-20T12:00:00Z"};
  const rows = [null, 4, "bad", [], valid];
  const options = {realisations:rows,routesById:{v1:{cotationReference:"5a"}},grades:["4a","5a"],isSuccessful:()=>true,now:Date.parse("2026-12-01")};
  assert.deepEqual(filterCprRealisations(rows), [valid]);
  assert.deepEqual(filterCprRealisations(rows,"2026-11-01T00:00:00Z"), [valid]);
  assert.deepEqual(calculateCpr(options).timeline.map(row=>row.id),["ok"]);
  const clean = [valid];
  assert.equal(filterCprRealisations(clean),clean);
});

test("monthly CPR: tied scores share rank and input remains unchanged", () => {
  const entries = [{participantId:"b",delta:2},{participantId:"c",delta:1},{participantId:"a",delta:2}];
  const original = JSON.stringify(entries);
  assert.deepEqual(rankCprProgress(entries).map(({participantId,rank})=>[participantId,rank]),[["a",1],["b",1],["c",3]]);
  assert.equal(JSON.stringify(entries),original);
  assert.deepEqual(rankCprProgress([]),[]);
});

test("HAL own-lookup-9a347b74dcd18e: inherited keys use the declared fallback", () => {
  for (const key of ["constructor", "__proto__", "toString", "hal_unknown_key"]) {
    assert.equal(hal_own_lookup_9a347b74dcd18e(key), "6%");
  }
  assert.equal(hal_own_lookup_9a347b74dcd18e("nom"), "8%");
});

test("domain facade preserves statistics and formatting exports", () => {
  for (const name of Object.keys(halDomainStats)) assert.equal(halDomain[name], halDomainStats[name]);
  for (const name of Object.keys(halDomainFormat)) assert.equal(halDomain[name], halDomainFormat[name]);
});

test("validation facade preserves errors and normalization", () => {
  assert.equal(halValidation.ValidationError, halValidationPrimitives.ValidationError);
  assert.throws(() => halValidationPrimitives.isoDate("2026-02-31", "date"), halValidation.ValidationError);
  assert.equal(halValidationPrimitives.isoDate("2026-12-14", "date"),"2026-12-14");
  assert.equal(halValidationPrimitives.strictBoolean("false","flag"),false);
});

test("extracted pose geometry retains null and visibility contracts", () => {
  assert.equal(halVideoGeometry.distance(null,{x:1,y:2}),0);
  assert.equal(halVideoGeometry.distance({x:0,y:0},{x:3,y:4}),5);
  assert.equal(halVideoGeometry.visibleLandmark([{x:0,y:0,visibility:0.1}],0,0.5),null);
  assert.equal(halVideoGeometry.buildFramePose([], {minVisibility:0.5},1),null);
  assert.equal(halVideo.normalizeObservedSpeed(null,{x:0,y:0},1,1),null);
});

test("session policy facade preserves authorization and capacity", () => {
  assert.equal(halSession.evaluateSessionMutation,halSessionPolicy.evaluateSessionMutation);
  assert.equal(halSession.assertSessionCapacity,halSessionPolicy.assertSessionCapacity);
  assert.deepEqual(halSessionPolicy.assertSessionCapacity([1,"1",null,"2"]),["1","2"]);
  const date="2026-12-14";
  const result=halSessionPolicy.evaluateSessionMutation({existingSession:{date,slot:"midi",status:"fermee"},requestedSession:{date,slot:"midi",status:"fermee",participantIds:["42"]},actorParticipantId:"42"});
  assert.equal(result.allowed,false);
  assert.equal(result.status,409);
});

test("backup filename facade preserves safe names", () => {
  assert.equal(halBackup.buildBackupFilename,halBackupNames.buildBackupFilename);
  assert.equal(halBackup.isSafeBackupFilename,halBackupNames.isSafeBackupFilename);
  assert.equal(halBackupNames.isSafeBackupFilename("../outside.dump"),false);
  assert.equal(halBackupNames.safeReason("MANUAL Test"),"manual-test");
});

test("chat helpers preserve attachment and reply contracts", () => {
  assert.equal(halChat.canFallbackChatReplyQuery,halChatHelpers.canFallbackChatReplyQuery);
  assert.equal(halChatHelpers.chatAttachmentType(Buffer.from("<svg/>")),"application/octet-stream");
  assert.equal(halChatHelpers.chatAttachmentType(Buffer.from("89504e470d0a1a0a","hex")),"image/png");
  assert.equal(halChatHelpers.decodeHeader("a%0Ab%0D"),"ab");
  assert.equal(halChatHelpers.publicMessageRow({id:42,attachmentName:"test.png"}).attachmentUrl,"/chat/messages/42/attachment");
});

test("realisation video input keeps ownership and normalization checks", async () => {
  assert.deepEqual(halRealisationInputs.normalizeVideoUrls([" a ","a",""]),["a"]);
  assert.throws(() => halRealisationInputs.normalizeVideoUrls("bad"), {status:400});
  await assert.rejects(halRealisationInputs.assertVideoUrlsBelongToRoute({query:async()=>({rowCount:1,rows:[{video_urls:["a"]}]})},"r",["b"]),{status:400});
  assert.equal(halRealisationInputs.rowToIntegrityCandidate({chute:true,assureur_id:"old"},{chute:false},"p").assureurId,"");
});

test("account email log formatting preserves result contract", () => {
  assert.deepEqual(halAccountEmail.emailLogDetails({sent:true,messageId:"id"},"synthetic@example.invalid"),{email:"synthetic@example.invalid",delivered:true,skipped:false,reason:null,messageId:"id"});
  assert.equal(halAccountEmail.emailLogDetails(null,"").delivered,false);
});

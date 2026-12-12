import test from "node:test";
import assert from "node:assert/strict";
import { decodeVideoFileName, readVideoChunkRequest, assertVideoChunkBody, validateStoredVideoChunks, cleanupExpiredVideoChunks, LOCAL_VIDEO_MAX_BYTES, VIDEO_UPLOAD_CHUNK_MAX_BYTES } from "../video-upload-policy.js";

const request = {params:{uploadId:"upload-123",partNumber:"0"},headers:{"x-total-parts":"2","x-total-bytes":"6","x-video-mime-type":"video/mp4","x-file-name":"essai%20voie.mp4"}};
test("métadonnées d'un transfert valide",()=>{
  assert.deepEqual(readVideoChunkRequest(request),{uploadId:"upload-123",partNumber:0,totalParts:2,totalBytes:6,mimeType:"video/mp4",fileName:"essai voie.mp4"});
});
for(const [key,value] of [["x-total-parts","0"],["x-total-parts","81"],["x-total-parts","1.5"],["x-total-parts",""],["x-total-bytes","0"],["x-total-bytes",String(LOCAL_VIDEO_MAX_BYTES+1)],["x-video-mime-type","text/html"]]){
  test("métadonnée refusée "+key+"="+value,()=>{
    assert.throws(()=>readVideoChunkRequest({...request,headers:{...request.headers,[key]:value}}),{status:400});
  });
}
for(const [key,value] of [["uploadId","../bad"],["partNumber","-1"],["partNumber","2"],["partNumber",""]]){
  test("paramètre transfert refusé "+key+"="+value,()=>{
    assert.throws(()=>readVideoChunkRequest({...request,params:{...request.params,[key]:value}}),{status:400});
  });
}
test("noms vidéo encodés, invalides, longs et retours ligne",()=>{
  assert.equal(decodeVideoFileName("%ZZ"),"video");
  assert.equal(decodeVideoFileName("a%0D%0Ab.mp4"),"ab.mp4");
  assert.equal(decodeVideoFileName("a".repeat(181)).length,180);
});
test("limites du contenu binaire",()=>{
  assert.doesNotThrow(()=>assertVideoChunkBody(Buffer.alloc(VIDEO_UPLOAD_CHUNK_MAX_BYTES)));
  assert.throws(()=>assertVideoChunkBody(Buffer.alloc(VIDEO_UPLOAD_CHUNK_MAX_BYTES+1)),{status:413});
  assert.throws(()=>assertVideoChunkBody(Buffer.alloc(0)),{status:400});
  assert.throws(()=>assertVideoChunkBody("data"),{status:400});
});
const rows=[0,1].map(part_number=>({part_number,route_id:"v1",realisation_id:"r1",file_name:"test.mp4",mime_type:"video/mp4",total_parts:2,total_bytes:6,content_bytes:3}));
test("assemblage complet et cohérent",()=>{
  assert.equal(validateStoredVideoChunks(rows,{expectedRouteId:"v1",expectedRealisationId:"r1"}).receivedBytes,6);
});
test("transfert vide et incomplet",()=>{
  assert.throws(()=>validateStoredVideoChunks([]),{status:400});
  assert.throws(()=>validateStoredVideoChunks(rows.slice(0,1)),{status:409});
});
for(const [key,value] of [["part_number",0],["route_id","v2"],["realisation_id","r2"],["file_name","other.mp4"],["mime_type","video/webm"],["total_parts",3],["total_bytes",7],["content_bytes",4]]){
  test("bloc incohérent "+key,()=>{
    assert.throws(()=>validateStoredVideoChunks([rows[0],{...rows[1],[key]:value}]),{status:409});
  });
}
test("assemblage pour une autre voie ou réalisation refusé",()=>{
  assert.throws(()=>validateStoredVideoChunks(rows,{expectedRouteId:"v2"}),{status:409});
  assert.throws(()=>validateStoredVideoChunks(rows,{expectedRealisationId:"r2"}),{status:409});
});
test("format stocké interdit",()=>{
  assert.throws(()=>validateStoredVideoChunks(rows.map(r=>({...r,mime_type:"text/html"}))),{status:400});
});
test("purge temporaire : reprise après erreur et limitation de fréquence",async()=>{
  let calls=0;
  const pool={query:async(sql)=>{assert.match(sql,/24 hours/);calls++;if(calls===1)throw Error("unavailable");}};
  await assert.rejects(cleanupExpiredVideoChunks(pool),/unavailable/);
  await cleanupExpiredVideoChunks(pool);
  await cleanupExpiredVideoChunks(pool);
  assert.equal(calls,2);
});

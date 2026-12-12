import test from "node:test";
import assert from "node:assert/strict";
import { installRealisationManagementRoutes } from "../realisation-management-routes.js";

const url = "/routes/v1/videos/vid1";
const other = "/routes/v1/videos/vid2";
function fixture({ owned = true, associated = true, source = true, shared = false, fail = false } = {}) {
  const handlers = new Map(), calls = [];
  let released = false;
  const app = {};
  for (const method of ["post","put","delete"]) app[method] = (path,...args) => handlers.set(method+" "+path,args.at(-1));
  const client = {
    async query(sql, params) {
      const normalized = sql.trim().replace(/\s+/g," ");
      calls.push({sql: normalized,params});
      if(normalized.includes("select voie_id, video_urls")) return {rowCount:Number(owned),rows:owned?[{voie_id:"v1",video_urls:associated?[url,other]:[other]}]:[]};
      if(normalized.includes("select file_name")) return {rowCount:Number(source),rows:source?[{file_name:"test.mp4"}]:[]};
      if(normalized.includes("select 1 from realisations")) return {rowCount:Number(shared),rows:shared?[{}]:[]};
      if(fail && normalized.startsWith("update realisations")) throw Error("database failure");
      if(normalized.startsWith("delete from realisations")) return {rowCount:2};
      return {rowCount:1,rows:[]};
    },
    release(){released=true;},
  };
  installRealisationManagementRoutes(app,{requireAuth:()=>{},pool:{connect:async()=>client}});
  async function request(path, participantId = "33") {
    const res={code:200,body:null,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
    await handlers.get("delete "+path)({auth:{user:{id:"42",participantId}},params:{id:"r1",videoId:"vid1"},headers:{}},res);
    return res;
  }
  return {request,calls,released:()=>released};
}
const path="/realisations/:id/videos/:videoId";
for(const [label,opts,status,last] of [
  ["non propriétaire",{owned:false},403,"rollback"],
  ["vidéo absente",{associated:false},404,"rollback"],
  ["source exclusive",{},200,"commit"],
  ["vidéo partagée",{shared:true},200,"commit"],
  ["source externe",{source:false},200,"commit"],
  ["erreur de stockage",{fail:true},500,"rollback"],
]) test("suppression vidéo : "+label,async()=>{
  const f=fixture(opts);
  const res=await f.request(path);
  assert.equal(res.code,status);
  assert.equal(f.calls.at(-1).sql,last);
  assert.equal(f.released(),true);
  if(status===200){
    assert.deepEqual(res.body.videoUrls,[other]);
    const permanent=!opts.shared && opts.source!==false;
    assert.equal(res.body.deletedPermanently,permanent);
    assert.equal(f.calls.some(c=>c.sql.startsWith("delete from route_videos")),permanent);
    const audit=f.calls.find(c=>c.sql.startsWith("insert into access_logs"));
    assert.equal(JSON.parse(audit.params[3]).deleted_permanently,permanent);
  }
  if(status===403 || status===404) assert.ok(!f.calls.some(c=>c.sql.startsWith("update")||c.sql.startsWith("delete")));
});
test("suppression vidéo interdite sans participant associé",async()=>{
  const f=fixture();
  assert.equal((await f.request(path,null)).code,403);
  assert.equal(f.calls.length,0);
});
test("réinitialisation personnelle limitée au participant courant",async()=>{
  const f=fixture();
  const res=await f.request("/realisations/me");
  assert.deepEqual(res.body,{ok:true,affected:2});
  assert.equal(f.calls.at(-1).sql,"commit");
  assert.ok(f.calls.filter(c=>c.sql.startsWith("delete")).every(c=>c.params[0]==="33"));
  assert.equal(f.released(),true);
});

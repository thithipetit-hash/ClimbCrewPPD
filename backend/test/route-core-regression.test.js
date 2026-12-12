import test from "node:test";
import assert from "node:assert/strict";
import { installRouteCoreRoutes } from "../route-core-routes.js";

const route = { id:"v1", numeroVoieUnique:"V1", numeroCorde:2, couleurPrises:"Bleu", cotationReference:"6a", cotationAjustee:"6a", nomVoie:"Essai", nomOuvreur:"Ouvreur", moulinetteOnly:false, active:true, dateCreation:"2026-12-12", tags:[] };
const row = { id:"v1", numero_voie_unique:"V1", numero_corde:2, couleur_prises:"Bleu", cotation_reference:"6a", active:true, rating_average:"4.5", rating_count:"2" };

function fixture({ exists=true, history=0, fail=false }={}) {
  const handlers = new Map(), calls = [];
  const auth = () => {}, admin = () => {};
  let released = false;
  const app = {};
  for (const method of ["get","post","put","delete"]) app[method]=(path,...args)=>handlers.set(method+" "+path,args);
  const pool = {
    async query(sql, params) {
      calls.push({sql:sql.trim(),params});
      if (fail) throw Error("database failure");
      if (sql.includes("from ropes")) return {rows:[{numero_corde:"2",actif:true,couleur_corde:"Rouge"}]};
      if (sql.includes("insert into routes")) return {rowCount:1,rows:[{...row,video_urls:params[12]}]};
      return {rowCount:Number(exists),rows:exists?[row]:[]};
    },
    async connect() {
      return {
        async query(sql,params) {
          calls.push({sql,params});
          if(sql.includes("for update")) return {rowCount:Number(exists),rows:exists?[row]:[]};
          if(sql.includes("count(*)")) return {rows:[{count:history}]};
          if(sql.startsWith("update routes")) return {rows:[{...row,active:false}]};
          if(fail && sql.startsWith("delete")) throw Error("database failure");
          return {rowCount:1,rows:[]};
        },
        release(){released=true;},
      };
    },
  };
  installRouteCoreRoutes(app,{requireAuth:auth,requireAdmin:admin,pool});
  async function request(method,path,body={}) {
    const chain=handlers.get(method+" "+path);
    assert.equal(chain[0],auth);
    if(method!=="get") assert.equal(chain[1],admin);
    const res={code:200,body:null,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
    await chain.at(-1)({body,params:{id:"v1"}},res);
    return res;
  }
  return {request,calls,released:()=>released};
}
test("lecture des cordes : types et couleur", async()=>{
  const f=fixture();
  const res=await f.request("get","/ropes");
  assert.deepEqual(res.body,[{numeroCorde:2,actif:true,couleurCorde:"Rouge"}]);
});
test("lecture des voies : notes numériques et cotation de repli",async()=>{
  const res=await fixture().request("get","/routes");
  assert.equal(res.body[0].ratingAverage,4.5);
  assert.equal(res.body[0].ratingCount,2);
  assert.equal(res.body[0].cotationAjustee,"6a");
});
for(const path of ["/ropes","/routes"]) test("erreur de lecture "+path,async()=>{
  assert.equal((await fixture({fail:true}).request("get",path)).code,500);
});
test("création de voie : liens vidéo normalisés et uniques",async()=>{
  const f=fixture();
  const urls=["https://example.invalid/video"," /routes/v1/videos/1 ","https://example.invalid/video",""];
  const res=await f.request("post","/routes",{...route,videoUrls:urls});
  assert.equal(res.code,201);
  assert.deepEqual(res.body.videoUrls,["https://example.invalid/video","/routes/v1/videos/1"]);
});
for(const [label,videoUrls] of [
  ["type incorrect","https://example.invalid"],
  ["protocole interdit",["file:///tmp/test"]],
  ["URL invalide",["not-a-url"]],
  ["URL trop longue",["https://example.invalid/"+"a".repeat(1000)]],
  ["plus de dix liens",Array.from({length:11},(_,i)=>"https://example.invalid/"+i)],
]) test("rejet vidéo : "+label,async()=>{
  const f=fixture();
  assert.equal((await f.request("post","/routes",{...route,videoUrls})).code,400);
  assert.equal(f.calls.length,0);
});
test("modification partielle : les vidéos non fournies restent inchangées",async()=>{
  const f=fixture();
  assert.equal((await f.request("put","/routes/:id",{nomVoie:"Renommée"})).code,200);
  assert.equal(f.calls[0].params[12],null);
});
test("modification d'une voie inexistante",async()=>{
  assert.equal((await fixture({exists:false}).request("put","/routes/:id",{nomVoie:"Renommée"})).code,404);
});
test("modification : lien vidéo invalide refusé avant SQL",async()=>{
  const f=fixture();
  assert.equal((await f.request("put","/routes/:id",{videoUrls:["ftp://example.invalid"]})).code,400);
  assert.equal(f.calls.length,0);
});
for(const [label,opts,status,last] of [
  ["absente",{exists:false},404,"rollback"],
  ["sans historique",{},200,"commit"],
  ["avec historique",{history:3},200,"commit"],
  ["erreur SQL",{fail:true},500,"rollback"],
]) test("suppression de voie "+label,async()=>{
  const f=fixture(opts);
  const res=await f.request("delete","/routes/:id");
  assert.equal(res.code,status);
  assert.equal(f.calls.at(-1).sql,last);
  assert.equal(f.released(),true);
  if(opts.history){
    assert.equal(res.body.archived,true);
    assert.equal(res.body.retainedRealisations,3);
    assert.equal(res.body.route.active,false);
    assert.ok(!f.calls.some(c=>c.sql.startsWith("delete")));
  }
});

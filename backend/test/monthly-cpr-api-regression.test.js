import test from "node:test";
import assert from "node:assert/strict";
import { getMonthlyCprRanking, finalizeMonthlyCpr, listMonthlyCprBadges } from "../monthly-cpr-service.js";

const now=new Date("2027-01-12T12:00:00Z");
const row={participantId:"7",styleRealisation:"a_vue",modeRealisation:"en_tete",cotationReference:"5a"};
const climbs=[{...row,id:"r1",voieId:"v1",dateRealisation:"2026-12-01"},{...row,id:"r2",voieId:"v2",dateRealisation:"2026-12-15",cotationReference:"6a"},{...row,id:"r3",voieId:"v3",dateRealisation:"2027-01-05",cotationReference:"6b"}];
function fixture({final=false,claim=true,fail=false,rows=climbs}={}){
  const calls=[];let released=false;
  const db={async query(sql,params=[]){
    const q=sql.trim().replace(/\s+/g," ");calls.push({q,params});
    if(q.startsWith("select 1 from monthly_cpr_periods"))return {rowCount:Number(final)};
    if(q.includes("from monthly_cpr_results"))return {rows:[{participantId:"7",rank:1,delta:2},{participantId:"8",rank:2,delta:1}]};
    if(q.includes("from realisations")){if(fail)throw Error("db failure");return {rows};}
    if(q.includes("from participants where id::text=any"))return {rows:[{id:"7",nom:"Test",prenom:"Membre",annee_naissance:1990}]};
    if(q.includes("from participant_badges pb"))return {rows:[{month:"2026-12",metadata:{delta:2}}]};
    if(q.startsWith("insert into monthly_cpr_periods"))return {rowCount:Number(claim)};
    return {rowCount:1,rows:[]};
  },release(){released=true;}};
  return {db,pool:{connect:async()=>db},calls,released:()=>released};
}
test("CPR : mois invalide refusé sans requête",async()=>{
  const f=fixture();
  await assert.rejects(getMonthlyCprRanking(f.db,"2027-12",now),RangeError);
  assert.equal(f.calls.length,0);
});
test("CPR : mois courant, classement vivant et données publiques",async()=>{
  const f=fixture();
  const r=await getMonthlyCprRanking(f.db,"2027-01",now);
  assert.equal(r.status,"live");assert.equal(r.ranking.length,1);
  assert.equal(r.ranking[0].participant.id,"7");assert.ok(r.ranking[0].delta>0);
  assert.ok(f.calls.some(c=>c.q.includes("profile_public is not false")));
});
test("CPR : classement clôturé masque les profils non retournés",async()=>{
  const f=fixture({final:true});
  const r=await getMonthlyCprRanking(f.db,"2026-12",now);
  assert.equal(r.status,"final");assert.deepEqual(r.ranking.map(x=>x.participantId),["7"]);
});
test("CPR : mois passé non clôturé",async()=>{
  const f=fixture();
  const r=await getMonthlyCprRanking(f.db,"2026-12",now);
  assert.equal(r.status,"pending");assert.deepEqual(r.ranking,[]);
});
test("CPR : clôture interdite du mois courant et idempotence",async()=>{
  const f=fixture({claim:false});
  assert.equal(await finalizeMonthlyCpr(f.pool,"2027-01",now),false);assert.equal(f.calls.length,0);
  assert.equal(await finalizeMonthlyCpr(f.pool,"2026-12",now),false);
  assert.equal(f.calls.at(-1).q,"commit");assert.ok(f.released());
});
test("CPR : clôture, récompense et annonce dans la même transaction",async()=>{
  const rows=[{...climbs[0],dateRealisation:"2026-11-01"},{...climbs[1],dateRealisation:"2026-12-15"}];
  const f=fixture({rows});
  assert.equal(await finalizeMonthlyCpr(f.pool,"2026-12",now),true);
  assert.ok(f.calls.some(c=>c.q.startsWith("insert into monthly_cpr_results")));
  assert.ok(f.calls.some(c=>c.q.startsWith("insert into participant_badges")));
  assert.ok(f.calls.some(c=>c.q.startsWith("insert into chat_messages")));
  assert.equal(f.calls.at(-1).q,"commit");assert.ok(f.released());
});
test("CPR : échec de clôture annule la transaction",async()=>{
  const f=fixture({fail:true});
  await assert.rejects(finalizeMonthlyCpr(f.pool,"2026-12",now),/db failure/);
  assert.equal(f.calls.at(-1).q,"rollback");assert.ok(f.released());
});
test("CPR : accès badges privés limité au propriétaire et administrateur",async()=>{
  for(const [viewer,allowed] of [[{participantId:"7"},true],[{role:"admin"},true],[{participantId:"8"},false]]){
    const f=fixture();assert.deepEqual(await listMonthlyCprBadges(f.db,"7",viewer),[{month:"2026-12",delta:2}]);
    assert.equal(f.calls[0].params[2],allowed);
  }
});

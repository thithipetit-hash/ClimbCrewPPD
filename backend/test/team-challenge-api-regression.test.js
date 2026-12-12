import test from "node:test";
import assert from "node:assert/strict";
import { installTeamChallenge2027Routes } from "../team-challenge-2027-routes.js";

function fixture({rows=[],fail=false}={}){
  const handlers=new Map(),calls=[];
  const auth=()=>{};
  const pool={query:async(sql,params)=>{calls.push({sql,params});if(fail)throw Error("database failure");return {rows};}};
  installTeamChallenge2027Routes({get:(path,...args)=>handlers.set(path,args)},{requireAuth:auth,pool});
  async function request(path,id){
    const chain=handlers.get(path);assert.equal(chain[0],auth);
    const res={code:200,body:null,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
    let error;
    await chain.at(-1)({params:{id},auth:{user:{participantId:"7"}}},res,e=>{error=e;});
    return {...res,error};
  }
  return {request,calls};
}
test("challenge : les profils privés contribuent sans apparaître nominativement",async()=>{
  const base={team:"monte-tes-pieds",prenom:"Test",nom:"Membre"};
  const f=fixture({rows:[{...base,id:"7",visible:true,styleRealisation:"a_vue",ascents:2},{...base,id:"7",visible:true,styleRealisation:"avec_repos",ascents:1},{...base,id:"8",visible:false,styleRealisation:"flash",ascents:5},{...base,id:"8",visible:false,styleRealisation:"projet",ascents:10}]});
  const res=await f.request("/team-challenge-2027");
  assert.equal(res.body.startsOn,"2027-01-01");
  assert.equal(res.body.teams[0].metres,80);
  assert.equal(res.body.teams[0].memberCount,2);
  assert.deepEqual(res.body.teams[0].members.map(m=>[m.id,m.metres]),[["7",30]]);
  assert.equal(f.calls[0].params[0],"7");
  assert.equal(f.calls[0].params[1],"2027-01-01");
});
for(const id of ["abc","-1","9223372036854775808","12345678901234567890"]){
  test("challenge : identifiant invalide "+id,async()=>{
    const f=fixture();assert.equal((await f.request("/team-challenge-2027/members/:id",id)).code,400);assert.equal(f.calls.length,0);
  });
}
test("challenge : équipe visible et absence d'équipe",async()=>{
  const a=fixture({rows:[{team:"monte-tes-pieds"}]});
  assert.deepEqual((await a.request("/team-challenge-2027/members/:id","7")).body,{name:"Monte tes pieds"});
  assert.deepEqual(a.calls[0].params,["7","7"]);
  assert.match(a.calls[0].sql,/profile_public/);
  const b=fixture();assert.deepEqual((await b.request("/team-challenge-2027/members/:id","8")).body,{name:null});
});
for(const path of ["/team-challenge-2027","/team-challenge-2027/members/:id"]){
  test("challenge : erreur SQL transmise "+path,async()=>{
    const f=fixture({fail:true});assert.match((await f.request(path,"7")).error.message,/database failure/);
  });
}

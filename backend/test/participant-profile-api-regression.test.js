import test from "node:test";
import assert from "node:assert/strict";
import {setPool} from "../admin-users/database.js";
import {updateOwnParticipantProfile,getParticipantCustomAvatar} from "../admin-users/participant-avatar-service.js";

const webp=Buffer.from("524946460400000057454250","hex");
const image="data:image/webp;base64,"+webp.toString("base64");
function fixture({row={id:7,nom:"Test",prenom:"Membre",profile_public:true,custom_avatar_image:image},fail=false}={}){
  const calls=[];
  setPool({query:async(sql,params)=>{calls.push({sql,params});if(fail)throw Error("unavailable");return {rows:row?[row]:[],rowCount:Number(Boolean(row))};}});
  const response=()=>({code:200,headers:{},status(code){this.code=code;return this;},json(body){this.body=body;return this;},setHeader(k,v){this.headers[k]=v;},vary(v){this.headers.Vary=v;},send(body){this.body=body;return this;},end(){return this;}});
  const request=(body={},id="7",user={participantId:"7",role:"user"},headers={})=>({body,params:{id},auth:{user},headers});
  return {calls,response,request};
}
test("profil sans association refusé",async()=>{
  const f=fixture(),res=f.response();await updateOwnParticipantProfile(f.request({},"7",{}),res);
  assert.equal(res.code,409);assert.equal(f.calls.length,0);
});
test("profil partiel : confidentialité, sexe et mesures conservées ou effacées explicitement",async()=>{
  const f=fixture(),res=f.response();
  await updateOwnParticipantProfile(f.request({profilePublic:false,sexe:"m",heightCm:175,weightKg:null,strictPullups:8,avatarId:"!!",crestId:"test_crest"}),res);
  assert.equal(res.code,200);
  const p=f.calls[0].params;
  assert.deepEqual(p.slice(0,11),[7,"gecko","test_crest",false,true,null,"h",true,175,true,null]);
  assert.equal(p[11],false);assert.equal(p[24],8);
  assert.equal(Object.hasOwn(res.body,"custom_avatar_image"),false);
});
for(const body of [{heightCm:79},{weightKg:251},{strictPullups:1.5},{sexe:"invalid"},{customAvatarImage:"bad"}]){
  test("profil : donnée invalide "+Object.keys(body)[0],async()=>{
    const f=fixture(),res=f.response();await updateOwnParticipantProfile(f.request(body),res);
    assert.equal(res.code,400);assert.equal(f.calls.length,0);
  });
}
test("profil : ajout ou suppression explicite de l'avatar",async()=>{
  for(const value of [image,""]){
    const f=fixture(),res=f.response();await updateOwnParticipantProfile(f.request({customAvatarImage:value}),res);
    assert.equal(res.code,200);assert.equal(f.calls[0].params[4],false);assert.equal(f.calls[0].params[5],value);
  }
});
test("profil : fiche absente et erreur de stockage",async()=>{
  for(const [opts,code] of [[{row:null},404],[{fail:true},500]]){
    const f=fixture(opts),res=f.response();await updateOwnParticipantProfile(f.request(),res);assert.equal(res.code,code);
  }
});
test("avatar : identifiant invalide",async()=>{
  const f=fixture(),res=f.response();await getParticipantCustomAvatar(f.request({},"-1"),res);
  assert.equal(res.code,400);assert.equal(f.calls.length,0);
});
test("avatar privé : propriétaire et administrateur seulement",async()=>{
  const row={id:7,profile_public:false,custom_avatar_image:image};
  for(const [user,code] of [[{participantId:"8",role:"user"},403],[{participantId:"7",role:"user"},200],[{role:"admin"},200]]){
    const f=fixture({row}),res=f.response();await getParticipantCustomAvatar(f.request({},"7",user),res);
    assert.equal(res.code,code);
  }
});
test("avatar public : en-têtes de sécurité, ETag et cache conditionnel",async()=>{
  const f=fixture(),res=f.response();await getParticipantCustomAvatar(f.request({},"7",{participantId:"8"}),res);
  assert.equal(res.code,200);assert.deepEqual(res.body,webp);assert.equal(res.headers["Content-Type"],"image/webp");
  assert.equal(res.headers["X-Content-Type-Options"],"nosniff");assert.equal(res.headers.Vary,"Cookie");
  const second=f.response();await getParticipantCustomAvatar(f.request({},"7",{participantId:"8"},{"if-none-match":res.headers.ETag}),second);
  assert.equal(second.code,304);
});
test("avatar : absence de fiche ou image, image corrompue et panne de base",async()=>{
  for(const [opts,code] of [[{row:null},404],[{row:{id:7,profile_public:true}},404],[{row:{id:7,profile_public:true,custom_avatar_image:"bad"}},500],[{fail:true},500]]){
    const f=fixture(opts),res=f.response();await getParticipantCustomAvatar(f.request(),res);assert.equal(res.code,code);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { setPool } from "../admin-users/database.js";
import { hashToken } from "../admin-users/security.js";
import { createResetCode, secureLogin, secureForgotPassword, secureResetPassword, secureAdminResetToken } from "../admin-users/auth-hardening-service.js";

const password = "Test_Regression1!";
const user = {id:42,participant_id:7,email:"member@example.invalid",role:"user",status:"active",password_hash:await bcrypt.hash(password,4)};
function fixture({users=[user],token=true,fail=false}={}) {
  const calls=[], cookies=[];
  let released=false;
  async function query(sql,params=[]){
    const normalized=sql.trim().replace(/\s+/g," ");
    calls.push({sql:normalized,params});
    if(fail && normalized.startsWith("select")) throw Error("database failure");
    if(normalized.startsWith("select") && normalized.includes("from users")) return {rows:users,rowCount:users.length};
    if(normalized.startsWith("select") && normalized.includes("from password_reset_tokens")) return {rows:token?[{id:1}]:[],rowCount:Number(token)};
    if(normalized.includes("returning *")) return {rows:[user],rowCount:1};
    return {rows:[],rowCount:1};
  }
  setPool({query,connect:async()=>({query,release(){released=true;}})});
  const res={code:200,body:null,status(code){this.code=code;return this;},json(body){this.body=body;return this;},cookie(name,value,opts){cookies.push({name,value,opts});}};
  const req=(body={},params={})=>({body,params,headers:{"user-agent":"Regression"},ip:"127.0.0.1"});
  return {calls,cookies,res,req,released:()=>released};
}
test("codes de récupération : format et unicité",()=>{
  const values=Array.from({length:32},()=>createResetCode());
  assert.equal(new Set(values).size,32);
  assert.ok(values.every(v=>/^[A-F0-9]{16}$/.test(v)));
});
test("connexion inconnue et mauvais mot de passe : même réponse",async()=>{
  const a=fixture({users:[]});
  await secureLogin(a.req({email:user.email,password}),a.res);
  const b=fixture();
  await secureLogin(b.req({email:user.email,password:"incorrect"}),b.res);
  assert.equal(a.res.code,401);
  assert.equal(b.res.code,401);
  assert.deepEqual(a.res.body,b.res.body);
  assert.equal(b.cookies.length,0);
});
for(const status of ["pending","revoked"]){
  test("connexion bloquée : "+status,async()=>{
    const f=fixture({users:[{...user,status}]});
    await secureLogin(f.req({email:user.email,password}),f.res);
    assert.equal(f.res.code,403);
    assert.equal(f.cookies.length,0);
  });
}
test("connexion active : session hachée et cookies distincts",async()=>{
  const f=fixture();
  await secureLogin(f.req({email:user.email,password}),f.res);
  assert.equal(f.res.code,200);
  assert.equal(f.res.body.user.id,"42");
  assert.equal(Object.hasOwn(f.res.body.user,"password_hash"),false);
  assert.equal(f.cookies.length,2);
  assert.equal(f.cookies[0].opts.httpOnly,true);
  assert.equal(f.cookies[1].opts.httpOnly,false);
  const insert=f.calls.find(c=>c.sql.startsWith("insert into user_sessions"));
  assert.equal(insert.params[1],hashToken(f.cookies[0].value));
});
test("connexion indisponible : réponse explicite sans cookie",async()=>{
  const f=fixture({fail:true});
  await secureLogin(f.req({email:user.email,password}),f.res);
  assert.equal(f.res.code,500);
  assert.equal(f.cookies.length,0);
});
test("mot de passe oublié : réponse identique compte inconnu ou inactif",async()=>{
  const a=fixture({users:[]});
  await secureForgotPassword(a.req({email:user.email}),a.res);
  const b=fixture({users:[{...user,status:"pending"}]});
  await secureForgotPassword(b.req({email:user.email}),b.res);
  assert.equal(a.res.code,200);
  assert.deepEqual(a.res.body,b.res.body);
  assert.ok(!b.calls.some(c=>c.sql.includes("insert into password_reset_tokens")));
});
test("mot de passe oublié sans email",async()=>{
  const f=fixture();
  await secureForgotPassword(f.req(),f.res);
  assert.equal(f.res.code,400);
  assert.equal(f.calls.length,0);
});
test("réinitialisation : champs manquants ou mot de passe faible",async()=>{
  for(const body of [{},{email:user.email,token:"test",password:"weak"}]){
    const f=fixture();
    await secureResetPassword(f.req(body),f.res);
    assert.equal(f.res.code,400);
    assert.equal(f.calls.length,0);
  }
});
test("réinitialisation : compte inconnu et code invalide ne se distinguent pas",async()=>{
  const body={email:user.email,token:"INVALID",password};
  const a=fixture({users:[]});
  await secureResetPassword(a.req(body),a.res);
  const b=fixture({token:false});
  await secureResetPassword(b.req(body),b.res);
  assert.equal(a.res.code,400);
  assert.deepEqual(a.res.body,b.res.body);
  assert.ok(a.released() && b.released());
  assert.equal(b.calls.at(-1).sql,"rollback");
});
test("réinitialisation réussie : révocation des sessions et des codes",async()=>{
  const f=fixture();
  await secureResetPassword(f.req({email:user.email,token:"VALID",password}),f.res);
  assert.equal(f.res.code,200);
  const update=f.calls.find(c=>c.sql.startsWith("update users set password_hash"));
  assert.ok(await bcrypt.compare(password,update.params[1]));
  assert.ok(f.calls.some(c=>c.sql.startsWith("update user_sessions set revoked_at")));
  assert.ok(f.calls.some(c=>c.sql.startsWith("update password_reset_tokens set used_at")));
  assert.ok(f.calls.some(c=>c.sql==="commit"));
  assert.equal(f.released(),true);
});
test("génération administrative : identifiant invalide et compte absent",async()=>{
  const a=fixture();
  await secureAdminResetToken(a.req({}, {id:"-1"}),a.res);
  assert.equal(a.res.code,400);
  const b=fixture({users:[]});
  await secureAdminResetToken(b.req({}, {id:"42"}),b.res);
  assert.equal(b.res.code,404);
});
test("génération administrative : code conservé uniquement sous forme hachée",async()=>{
  const f=fixture();
  await secureAdminResetToken(f.req({}, {id:"42"}),f.res);
  assert.equal(f.res.code,200);
  const insert=f.calls.find(c=>c.sql.startsWith("insert into password_reset_tokens"));
  assert.equal(insert.params[1],hashToken(f.res.body.resetToken));
  assert.equal(f.released(),true);
});

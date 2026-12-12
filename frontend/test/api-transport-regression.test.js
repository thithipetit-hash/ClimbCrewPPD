import test from "node:test";
import assert from "node:assert/strict";
import { apiFetch, apiUpload, apiUploadVideoInChunks, readCookie, csrfHeaders, downloadFile } from "../src/lib/api.js";

function mockBrowser(t, fetchImpl, cookie="climbcrew_csrf=example; other=value") {
  const oldDocument=Object.getOwnPropertyDescriptor(globalThis,"document");
  const oldFetch=globalThis.fetch;
  Object.defineProperty(globalThis,"document",{configurable:true,value:{cookie}});
  globalThis.fetch=fetchImpl;
  t.after(()=>{globalThis.fetch=oldFetch;if(oldDocument)Object.defineProperty(globalThis,"document",oldDocument);else delete globalThis.document;});
}
test("lecture des cookies et protection CSRF selon méthode",t=>{
  mockBrowser(t,()=>{});
  assert.equal(readCookie("other"),"value");
  assert.equal(readCookie("absent"),"");
  for(const m of ["get","HEAD","OPTIONS"])assert.deepEqual(csrfHeaders(m),{});
  assert.deepEqual(csrfHeaders("patch"),{"X-CSRF-Token":"example"});
});
test("API JSON : méthode, cookies, en-têtes supplémentaires et réponse 204",async t=>{
  let options;
  mockBrowser(t,async(url,opts)=>{assert.equal(url,"/test");options=opts;return new Response(null,{status:204});});
  assert.equal(await apiFetch("/test",{method:"patch",headers:{"X-Test":"ok"}}),null);
  assert.equal(options.method,"PATCH");assert.equal(options.credentials,"include");
  assert.equal(options.headers["X-CSRF-Token"],"example");assert.equal(options.headers["X-Test"],"ok");
});
for(const [status,body,expected] of [[401,'{"error":"Identifiants invalides"}',"Email ou mot de passe incorrect."],[403,'{"errors":[{"detail":"Droit refusé"}]}',"Droit refusé"],[502,"<html>Proxy</html>","Le serveur a rencontré une erreur"],[409,"","conflit"],[422,"Erreur lisible","Erreur lisible"],[429,'{"other":{"message":"Limite"}}',"Limite"]]){
  test("API : message HTTP "+status,async t=>{
    mockBrowser(t,async()=>new Response(body,{status}));
    await assert.rejects(apiFetch("/test"),e=>e.message.includes(expected));
  });
}
test("API : interruption volontaire et panne réseau distinguées",async t=>{
  const abort=new DOMException("aborted","AbortError");let failure=abort;
  mockBrowser(t,async()=>{throw failure;});
  await assert.rejects(apiFetch("/test"),e=>e===abort);
  failure=new TypeError("network");
  await assert.rejects(apiFetch("/test"),e=>/Impossible de joindre/.test(e.message)&&e.cause===failure);
});
test("API : téléchargement entrant avec nom encodé et MIME",async t=>{
  const file=new File(["abc"],"essai vidéo.mp4",{type:"video/mp4"});
  mockBrowser(t,async(url,opts)=>{
    assert.equal(opts.body,file);assert.equal(opts.headers["Content-Type"],"video/mp4");
    assert.equal(opts.headers["X-File-Name"],encodeURIComponent(file.name));
    return Response.json({ok:true});
  });
  assert.deepEqual(await apiUpload("/upload",file),{ok:true});
});
test("vidéo fragmentée : ordre, tailles, progression et finalisation",async t=>{
  const calls=[],progress=[];
  mockBrowser(t,async(url,opts)=>{calls.push({url,opts});return Response.json({ok:true});});
  const file=new File([new Uint8Array(600000)],"clip.mp4",{type:"video/mp4"});
  await apiUploadVideoInChunks("/video/",file,{chunkBytes:262144,onProgress:p=>progress.push(p)});
  assert.equal(calls.length,4);
  for(let i=0;i<3;i++){
    assert.ok(calls[i].url.endsWith("/chunks/"+i));
    assert.equal(calls[i].opts.headers["X-Total-Parts"],"3");
    assert.equal(calls[i].opts.body.size,i===2?75712:262144);
  }
  assert.ok(calls[3].url.endsWith("/complete"));
  assert.equal(progress.at(-1).uploadedBytes,file.size);
  assert.equal(JSON.parse(calls[3].opts.body).totalParts,3);
});
test("vidéo : fichier vide, trop volumineux et transfert interrompu",async t=>{
  let calls=0;
  mockBrowser(t,async()=>{calls++;return new Response("",{status:413});});
  await assert.rejects(apiUploadVideoInChunks("/video",null),/vide/);
  await assert.rejects(apiUploadVideoInChunks("/video",{size:50*1024*1024+1}),/volumineuse/);
  await assert.rejects(apiUploadVideoInChunks("/video",new File(["abc"],"a.mp4")),/volumineux/);
  assert.equal(calls,1);
});
test("export local : création et révocation de l'URL temporaire",t=>{
  mockBrowser(t,()=>{});
  let clicked=false;const link={click(){clicked=true;}};
  globalThis.document.createElement=tag=>{assert.equal(tag,"a");return link;};
  downloadFile("test.json","{}");
  assert.equal(link.download,"test.json");assert.ok(clicked);assert.match(link.href,/^blob:/);
});

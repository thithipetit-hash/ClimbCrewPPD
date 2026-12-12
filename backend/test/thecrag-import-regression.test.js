import test from "node:test";
import assert from "node:assert/strict";
import { parseTheCragXls } from "../thecrag-xls.js";
import { importTheCragRealisations } from "../thecrag-import-service.js";

const headers=["Route Name","Ascent ID","Ascent Type","Route Grade","Ascent Gear Style","Crag Name","Comment","Ascent Date","With"];
// Minimal synthetic OLE/BIFF workbook, with no member data or external dependency.
function record(id, data) {
  const h=Buffer.alloc(4);h.writeUInt16LE(id);h.writeUInt16LE(data.length,2);
  return Buffer.concat([h,data]);
}
function cell(row,col,value) {
  const numeric=typeof value==="number";
  const bytes=numeric?Buffer.alloc(14):Buffer.alloc(8+Buffer.byteLength(value,"latin1"));
  bytes.writeUInt16LE(row);bytes.writeUInt16LE(col,2);
  if(numeric) bytes.writeDoubleLE(value,6);
  else {bytes.writeUInt16LE(value.length,6);bytes.write(value,8,"latin1");}
  return record(numeric?0x0203:0x0204,bytes);
}
function workbook(rows, columns=headers) {
  const sheetName=Buffer.from("Ascents");
  const bound=Buffer.alloc(8+sheetName.length);
  bound.writeUInt32LE(4+bound.length+4);bound[6]=sheetName.length;sheetName.copy(bound,8);
  const eof=record(0x000a,Buffer.alloc(0));
  const data=Buffer.concat([record(0x0085,bound),eof,...[columns,...rows].flatMap((r,i)=>r.map((v,j)=>cell(i,j,v))),eof]);
  const sectors=Math.ceil(data.length/512);
  assert.ok(sectors<125);
  const file=Buffer.alloc((3+sectors)*512);
  Buffer.from("d0cf11e0a1b11ae1","hex").copy(file);
  file.writeUInt16LE(9,30);file.writeUInt16LE(6,32);
  file.writeUInt32LE(1,44);file.writeUInt32LE(1,48);file.writeUInt32LE(4096,56);
  file.writeUInt32LE(0xfffffffe,60);file.writeUInt32LE(0xfffffffe,68);
  file.fill(255,76,512);file.writeUInt32LE(0,76);
  const fat=file.subarray(512,1024);fat.fill(255);
  fat.writeUInt32LE(0xfffffffd,0);fat.writeUInt32LE(0xfffffffe,4);
  for(let i=0;i<sectors;i++) fat.writeUInt32LE(i===sectors-1?0xfffffffe:i+3,(i+2)*4);
  function directory(offset,name,type,start,size){
    const bytes=Buffer.from(name+"\0","utf16le");bytes.copy(file,offset);
    file.writeUInt16LE(bytes.length,offset+64);file[offset+66]=type;
    file.writeUInt32LE(start,offset+116);file.writeUInt32LE(size,offset+120);
  }
  directory(1024,"Root Entry",5,0xfffffffe,0);
  directory(1152,"Workbook",2,2,data.length);
  data.copy(file,1536);
  return file;
}
const day=46368;
const date=new Date((day-25569)*86400000).toISOString().slice(0,10);
const ascent=(id,type="Onsight",route="2_bleue - Essai",serial=day)=>[route,id,type,"6a","Moulinette","Club","Test",serial,"Binome"];
test("lecture des colonnes et valeurs XLS synthétiques",()=>{
  const rows=parseTheCragXls(workbook([ascent(123)]));
  assert.equal(rows[0]["Ascent ID"],123);
  assert.equal(rows[0]["Ascent Date"],day);
  assert.equal(rows[0]["Route Name"],"2_bleue - Essai");
});
test("refus d'un fichier invalide et des colonnes manquantes",()=>{
  assert.throws(()=>parseTheCragXls(Buffer.from("invalid")),/xls valide/);
  assert.throws(()=>parseTheCragXls(workbook([],["Route Name"])),/Colonne theCrag manquante/);
});
function fixture({paid=true,existing=true,fail=false}={}){
  const calls=[],ids=new Set();let released=false;
  const client={async query(sql,params=[]){
    const q=sql.trim().replace(/\s+/g," ");calls.push({q,params});
    if(q.startsWith("select cotisation"))return {rows:[{cotisation:paid}]};
    if(q.includes("from routes"))return {rows:[{id:"v1",numero_corde:2,couleur_prises:"bleu",nom_voie:"Autre",cotation_reference:"6a"},{id:"v2",numero_corde:2,couleur_prises:"bleu",nom_voie:"Essai",cotation_reference:"6a"}]};
    if(q.startsWith("select id from sessions"))return {rows:existing?[{id:"s1"}]:[]};
    if(q.startsWith("select id, status"))return {rows:[{id:params[0],status:"encadree"}]};
    if(q.startsWith("select participant_id"))return {rows:[]};
    if(q.startsWith("insert into realisations")){
      if(fail)throw Error("database failure");
      const fresh=!ids.has(params[0]);ids.add(params[0]);return {rowCount:Number(fresh)};
    }
    return {rowCount:1,rows:[]};
  },release(){released=true;}};
  return {pool:{connect:async()=>client},calls,released:()=>released};
}
test("import : doublons, date de début, voie introuvable, identifiant absent",async()=>{
  const f=fixture();
  const buffer=workbook([ascent(123),ascent(123),ascent(124,"Flash"),ascent(125,"Attempt","2_bleue - Essai",day-1),ascent(126,"Flash","99_rouge"),ascent("")]);
  const r=await importTheCragRealisations({pool:f.pool,participantId:"7",buffer,startDate:date});
  assert.equal(r.imported,2);assert.equal(r.duplicates,1);assert.equal(r.filteredBeforeStart,1);assert.equal(r.unmatched,1);assert.equal(r.invalid,1);
  assert.equal(r.registrationsAdded,1);assert.equal(r.sessionsCreated,0);
  const inserted=f.calls.filter(c=>c.q.startsWith("insert into realisations"));
  assert.equal(inserted[0].params[3],"v2");assert.equal(inserted[0].params[5],"a_vue");assert.equal(inserted[0].params[8],"moulinette");
  assert.equal(inserted[2].params[5],"flash");assert.equal(f.calls.at(-1).q,"commit");assert.ok(f.released());
});
test("import : création de séance et styles de réalisation",async()=>{
  const f=fixture({existing:false});
  const types=["Hang dog","Attempt","Project","Red point","Unknown"];
  const r=await importTheCragRealisations({pool:f.pool,participantId:"7",buffer:workbook(types.map((t,i)=>ascent(i+1,t))),startDate:date});
  assert.equal(r.sessionsCreated,1);assert.equal(r.imported,5);
  assert.deepEqual(f.calls.filter(c=>c.q.startsWith("insert into realisations")).map(c=>c.params[5]),["avec_repos","non_enchainee","projet","travaillee","travaillee"]);
});
test("import : cotisation obligatoire et rollback sur erreur",async()=>{
  for(const options of [{paid:false},{fail:true}]){
    const f=fixture(options);
    await assert.rejects(importTheCragRealisations({pool:f.pool,participantId:"7",buffer:workbook([ascent(1)]),startDate:date}),options.paid===false?{status:403}:/database failure/);
    assert.equal(f.calls.at(-1).q,"rollback");assert.ok(f.released());
  }
});

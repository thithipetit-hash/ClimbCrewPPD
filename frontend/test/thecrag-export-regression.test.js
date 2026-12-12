import test from "node:test";
import assert from "node:assert/strict";
import { buildTheCragExport } from "../src/lib/thecrag.js";

const participant={prenom:"Élodie",nom:"Test"};
const route={numeroCorde:2,nomVoie:"Essai",nomOuvreur:"Ouvreur",couleurPrises:"Bleu",cotationReference:"6a",cotationAjustee:"6a+",tags:["unknown-tag"]};
const climb=(date,styleRealisation="a_vue",modeRealisation="en_tete",voieId="v1")=>({dateRealisation:date,styleRealisation,modeRealisation,voieId});
test("export theCrag : date de début obligatoire",()=>{
  assert.throws(()=>buildTheCragExport({participant,startDate:"12/12/2026"}),/date de début/);
});
test("export theCrag : filtrage inclusif et ordre chronologique",()=>{
  const result=buildTheCragExport({participant,startDate:" 2026-12-01 ",routesById:{v1:route},realisations:[climb("2026-12-12","flash"),climb("2026-11-30"),climb("2026-12-01")]});
  assert.equal(result.count,2);
  assert.equal(result.startDate,"2026-12-01");
  assert.match(result.filename,/test-elodie-depuis-2026-12-01\.csv$/);
  assert.ok(result.csv.indexOf("2026-12-01")<result.csv.indexOf("2026-12-12"));
  assert.ok(!result.csv.includes("2026-11-30"));
  assert.ok(result.csv.includes('"6a+"'));
  assert.ok(result.csv.includes("Ouvreur : Ouvreur"));
  assert.ok(result.csv.includes("unknown-tag"));
});
test("export theCrag : voie manquante et moulinette",()=>{
  const result=buildTheCragExport({participant,startDate:"2026-12-01",realisations:[climb("2026-12-12","flash","moulinette","unknown")]});
  assert.equal(result.count,1);
  assert.match(result.csv,/Voie corde 0/);
  assert.match(result.csv,/Top rope/);
});
test("export theCrag : aucune réalisation, en-têtes conservés",()=>{
  const result=buildTheCragExport({participant,startDate:"2026-12-01"});
  assert.equal(result.count,0);
  assert.equal(result.csv.split("\r\n").length,1);
  assert.ok(result.csv.includes('"country"'));
});
test("export theCrag : échappement des guillemets et protection CSV",()=>{
  const result=buildTheCragExport({participant,startDate:"2026-12-01",routesById:{v1:{...route,nomVoie:'=SUM(1;2)'}},realisations:[{...climb("2026-12-12"),commentaire:'Un "test"'}]});
  assert.ok(result.csv.includes("'=SUM(1;2)"));
  assert.ok(result.csv.includes('Un ""test""'));
});

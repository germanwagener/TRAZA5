import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {empty,operate,trace} from '../domain.mjs';

function fixture(){
 const s=empty('Empresa de prueba');
 const sector=operate(s,'master',{collection:'sectors',name:'Elaboración'});
 const raw=operate(s,'master',{collection:'items',name:'Queso de prueba',kind:'raw',unit:'kg'});
 const pie=operate(s,'master',{collection:'items',name:'Pizza de prueba',kind:'product',unit:'u'});
 const opening=operate(s,'opening',{itemId:raw.id,date:'2026-12-01',expiry:'2027-02-04',qty:8.42,supplierLot:'040826',note:'Registro de origen'});
 const opened=s.lots.find(l=>l.id===opening.lotId);
 const output={id:'output-lot',itemId:pie.id,code:'021226',date:'2026-12-02',remaining:2,qty:2,sectorId:sector.id};
 s.lots.push(output);
 s.productions.push({id:'production',itemId:pie.id,lotId:output.id,date:output.date,batches:2,recipe:{version:1,components:[{itemId:raw.id,qty:.05}]},inputs:[{lotId:opened.id,itemId:raw.id,qty:.1}]});
 return {s,raw,opened,output};
}

test('un saldo inicial fechado conserva su origen y no genera advertencia, directo ni como insumo',()=>{
 const {s,opened,output}=fixture(), before=JSON.stringify(s);
 assert.equal(opened.incomplete,true);
 const direct=trace(s,opened.id);
 assert.equal(direct.root.source,'opening');
 assert.equal(direct.root.supplier,'Saldo inicial');
 assert.equal(direct.root.supplierLot,'040826');
 assert.equal(direct.root.date,'2026-12-01');
 assert.equal(direct.root.note,'Registro de origen');
 assert.deepEqual(direct.warnings,[]);
 assert.equal(direct.incomplete,false);
 assert.ok(direct.descendants.includes(output.id));
 const upstream=trace(s,output.id);
 assert.deepEqual(upstream.warnings,[]);
 assert.equal(upstream.consumptions[0].date,'2026-12-01');
 assert.equal(upstream.consumptions[0].source,'opening');
 assert.equal(upstream.consumptions[0].qty,.1);
 assert.equal(JSON.stringify(s),before);
});

test('un saldo inicial sin fecha válida sigue marcado para revisión',()=>{
 for(const invalid of ['',null,'2026-02-30','2026-13-01']){
  const {s,opened,output}=fixture();
  opened.date=invalid;
  assert.deepEqual(trace(s,output.id).warnings.map(w=>w.code),['opening_missing_date']);
 }
});

test('con fecha, siguen visibles los desvíos reales y los orígenes sin respaldo',()=>{
 const {s,opened,output}=fixture();
 s.productions[0].inputs[0].qty=.04;
 assert.deepEqual(trace(s,output.id).warnings.map(w=>w.code),['quantity_mismatch']);
 s.adjustments=[];
 assert.ok(trace(s,opened.id).warnings.some(w=>w.code==='missing_origin'));
 s.lots=s.lots.filter(l=>l.id!==opened.id);
 assert.ok(trace(s,output.id).warnings.some(w=>w.code==='missing_lot'));
});

test('la pantalla Trazar muestra la fecha y el saldo inicial sin recuadro rojo',async()=>{
 const {s,opened,output}=fixture();
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const render=app.slice(app.indexOf('async function traceShow(id)'),app.indexOf('const defaultDelivery='));
 const target={innerHTML:''};
 const context={user:{auditMode:false},view:'trace',api:async path=>trace(s,decodeURIComponent(path.split('lot=')[1])),
  $:()=>target,esc:x=>String(x??''),num:x=>String(x??''),kindName:x=>x,visibleLot:x=>x?.supplierLot||x?.code||'',
  rows:(headers,values)=>JSON.stringify([headers,values]),documentLinks:()=>'',
  name:(_tag,id)=>s.items.find(i=>i.id===id)?.name||'',item:id=>s.items.find(i=>i.id===id),lot:id=>s.lots.find(i=>i.id===id)};
 const traceShow=runInNewContext(render+';traceShow',context);
 await traceShow(opened.id);
 assert.match(target.innerHTML,/Saldo inicial/);
 assert.match(target.innerHTML,/2026-12-01/);
 assert.match(target.innerHTML,/040826/);
 assert.doesNotMatch(target.innerHTML,/Datos que requieren revisión/);
 await traceShow(output.id);
 assert.match(target.innerHTML,/2026-12-01/);
 assert.doesNotMatch(target.innerHTML,/Datos que requieren revisión/);
 s.productions[0].inputs[0].qty=.04;
 await traceShow(output.id);
 assert.match(target.innerHTML,/Datos que requieren revisión/);
});

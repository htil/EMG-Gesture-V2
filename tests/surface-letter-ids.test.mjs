// Surface letters and sequential participant IDs (A01 .. shown as A-01). Disposable stores, SYNTHETIC data, real dispatcher.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dispatchStudyRequest} from '../server/study-api.mjs';
import {ensureSurfaceLetter,readDevice,patchDevice} from '../server/classroom-protocol.mjs';
process.env.EMG_ADMIN_PIN='classroom-test-only';
const roots=[];test.after(()=>{for(const r of roots)fs.rmSync(r,{recursive:true,force:true});});
const mk=()=>{const r=fs.mkdtempSync(path.join(os.tmpdir(),'letter-'));roots.push(r);return r;};
const call=(r,method,url,body={},admin=true)=>{const u=new URL(url,'http://local');return dispatchStudyRequest(r,{method,pathname:u.pathname,searchParams:u.searchParams,headers:admin?{'x-admin-pin':process.env.EMG_ADMIN_PIN}:{},body});};
const session=async(r,n=1)=>(await call(r,'POST','/experiments',{name:'L'+n,protocolVersion:'classroom-between-subject-v1',classroomId:'C'+n,classroomSessionId:'C'+n+'-1',assignedCondition:n%2?'button':'threshold',capturesMin:1,capturesMax:1,obstacleCount:2})).body;
const issue=async(r,e,count,isTestParticipant)=>call(r,'POST','/participants/generate',{experimentId:e.id,count,isTestParticipant});
const ids=async(r,e,count,test)=>(await issue(r,e,count,test)).body.participants.map(p=>p.id);

test('ensureSurfaceLetter creates the device with the letter and is idempotent',()=>{
 const r=mk();const d=ensureSurfaceLetter(r,'A');assert.equal(d.letter,'A');
 assert.equal(readDevice(r).letter,'A');assert.equal(ensureSurfaceLetter(r,'A').deviceId,d.deviceId);
});
test('a different letter for an existing data folder is refused',()=>{
 const r=mk();ensureSurfaceLetter(r,'A');assert.throws(()=>ensureSurfaceLetter(r,'B'),/Surface A/);assert.equal(readDevice(r).letter,'A');
});
test('invalid letters are refused and create nothing',()=>{
 for(const bad of ['a','AB','1','',' ',null,undefined,7,'Ä']){const r=mk();assert.throws(()=>ensureSurfaceLetter(r,bad),/letter/i,String(bad));assert.equal(fs.existsSync(path.join(r,'device.json')),false);}
});
test('the letter cannot be changed through the device label endpoint',()=>{
 const r=mk();ensureSurfaceLetter(r,'A');assert.throws(()=>patchDevice(r,{letter:'B'}));assert.throws(()=>patchDevice(r,{label:'x',letter:'B'}));
 assert.equal(patchDevice(r,{label:'HTIL 2'}).letter,'A');
});
test('a legacy device without a letter can receive one only before any classroom evidence exists',async()=>{
 const r=mk();readDevice(r);assert.equal(ensureSurfaceLetter(r,'C').letter,'C');
 const r2=mk();readDevice(r2);await session(r2);assert.throws(()=>ensureSurfaceLetter(r2,'C'),/letter|evidence/i);
});
test('IDs are the letter plus a two-digit sequence starting at 01, in order',async()=>{
 const r=mk();ensureSurfaceLetter(r,'A');const got=await ids(r,await session(r),20,false);
 assert.deepEqual(got,Array.from({length:20},(_,i)=>'A'+String(i+1).padStart(2,'0')));
});
test('numbering continues across later batches and later classroom sessions on the same Surface',async()=>{
 const r=mk();ensureSurfaceLetter(r,'B');const e1=await session(r,1);
 assert.deepEqual(await ids(r,e1,3,false),['B01','B02','B03']);assert.deepEqual(await ids(r,e1,2,false),['B04','B05']);
 const e2=await session(r,2);assert.deepEqual(await ids(r,e2,2,false),['B06','B07']);
});
test('two Surfaces with different letters can never issue the same ID',async()=>{
 const a=mk(),b=mk();ensureSurfaceLetter(a,'A');ensureSurfaceLetter(b,'B');
 const all=[...await ids(a,await session(a),20,false),...await ids(b,await session(b),20,false)];assert.equal(new Set(all).size,40);
});
test('IDs typed in lower case, with a hyphen or with spaces are accepted at join',async()=>{
 const r=mk();ensureSurfaceLetter(r,'A');await ids(r,await session(r),7,false);
 for(const typed of ['A07','a07','A-07','a-07',' A 07 ']){const res=await call(r,'POST','/join',{id:typed},false);assert.equal(res.status,200,`${typed}: ${JSON.stringify(res.body).slice(0,120)}`);}
});
test('an unissued number is refused at join',async()=>{
 const r=mk();ensureSurfaceLetter(r,'A');await ids(r,await session(r),3,false);assert.notEqual((await call(r,'POST','/join',{id:'A04'},false)).status,200);
});
test('legitimate resume: joining the same ID again keeps one participant and issues nothing new',async()=>{
 const r=mk();ensureSurfaceLetter(r,'A');const e=await session(r);await ids(r,e,2,false);
 const count=async()=>(await call(r,'GET',`/participants?experimentId=${e.id}`)).body.participants.length;const before=await count();
 for(const t of ['A01','a-01','A01'])assert.equal((await call(r,'POST','/join',{id:t},false)).status,200);
 assert.equal(await count(),before);
});
test('rehearsal letters X-Z issue only test IDs; real letters A-W issue only real IDs; a refusal locks nothing',async()=>{
 const x=mk();ensureSurfaceLetter(x,'X');const ex=await session(x);
 assert.equal((await issue(x,ex,1,false)).status,409);
 let exps=(await call(x,'GET','/experiments')).body.experiments;assert.equal(exps.find(e=>e.id===ex.id).configurationLocked===true,false,'a refused issuance must not lock the configuration');
 assert.deepEqual(await ids(x,ex,2,true),['X01','X02']);
 const a=mk();ensureSurfaceLetter(a,'A');const ea=await session(a);
 assert.equal((await issue(a,ea,1,true)).status,409);exps=(await call(a,'GET','/experiments')).body.experiments;assert.equal(exps.find(e=>e.id===ea.id).configurationLocked===true,false);
 assert.deepEqual(await ids(a,ea,1,false),['A01']);
});
test('a Surface refuses to issue past 99 and issues nothing in the refused batch',async()=>{
 const r=mk();ensureSurfaceLetter(r,'A');const e=await session(r);assert.equal((await issue(r,e,98,false)).status,201);
 assert.equal((await issue(r,e,2,false)).status,409);assert.equal((await call(r,'GET',`/participants?experimentId=${e.id}`)).body.participants.length,98);
 assert.deepEqual(await ids(r,e,1,false),['A99']);
});
test('without a letter, existing behaviour is unchanged (long IDs still issued and valid)',async()=>{
 const r=mk();const [id]=await ids(r,await session(r),1,true);assert.match(id,/^P[0-9A-F]{32}$/);assert.equal((await call(r,'POST','/join',{id},false)).status,200);
});
test('the export manifest carries the letter',async()=>{
 const r=mk();ensureSurfaceLetter(r,'A');const e=await session(r);await ids(r,e,1,false);
 const res=await call(r,'GET',`/export/${e.id}/collection`);assert.equal(res.status,200);
 const m=res.buffer.toString('latin1').match(/"device": (\{[^}]*\})/);assert.ok(m);const device=JSON.parse(m[1]);assert.equal(device.letter,'A');assert.equal(device.deviceId,readDevice(r).deviceId);
});

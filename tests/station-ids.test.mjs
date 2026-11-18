// Station numbers and short participant IDs. Disposable stores, SYNTHETIC data, real dispatcher.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dispatchStudyRequest} from '../server/study-api.mjs';
import {ensureStation,readDevice,patchDevice} from '../server/classroom-protocol.mjs';
process.env.EMG_ADMIN_PIN='classroom-test-only';
const roots=[];test.after(()=>{for(const r of roots)fs.rmSync(r,{recursive:true,force:true});});
const mk=()=>{const r=fs.mkdtempSync(path.join(os.tmpdir(),'station-'));roots.push(r);return r;};
const call=(r,method,url,body={},admin=true)=>{const u=new URL(url,'http://local');return dispatchStudyRequest(r,{method,pathname:u.pathname,searchParams:u.searchParams,headers:admin?{'x-admin-pin':process.env.EMG_ADMIN_PIN}:{},body});};
const experiment=async r=>(await call(r,'POST','/experiments',{name:'Station',protocolVersion:'classroom-between-subject-v1',classroomId:'ST',classroomSessionId:'ST1',assignedCondition:'button',capturesMin:1,capturesMax:1,obstacleCount:2})).body;
const generate=async(r,e,count)=>(await call(r,'POST','/participants/generate',{experimentId:e.id,count,isTestParticipant:true})).body.participants.map(p=>p.id);

test('ensureStation creates the device with the station and is idempotent',()=>{
 const r=mk();const d=ensureStation(r,7);assert.equal(d.station,7);
 assert.equal(readDevice(r).station,7);assert.equal(readDevice(r).deviceId,d.deviceId);
 assert.equal(ensureStation(r,7).deviceId,d.deviceId);
});
test('a different station for an existing data folder is refused',()=>{
 const r=mk();ensureStation(r,7);assert.throws(()=>ensureStation(r,8),/station/i);assert.equal(readDevice(r).station,7);
});
test('invalid station numbers are refused and create nothing',()=>{
 for(const bad of [0,100,-1,1.5,'7','x',null,undefined,NaN]){const r=mk();assert.throws(()=>ensureStation(r,bad),/station/i,String(bad));assert.equal(fs.existsSync(path.join(r,'device.json')),false);}
});
test('the station cannot be changed through the device label endpoint',()=>{
 const r=mk();ensureStation(r,7);
 assert.throws(()=>patchDevice(r,{station:9}));assert.throws(()=>patchDevice(r,{label:'x',station:9}));
 assert.equal(patchDevice(r,{label:'HTIL 2'}).station,7);
});
test('a legacy device without a station can receive one only before any classroom evidence exists',async()=>{
 const r=mk();readDevice(r);assert.equal(readDevice(r).station,undefined);assert.equal(ensureStation(r,3).station,3);
 const r2=mk();readDevice(r2);await experiment(r2);assert.throws(()=>ensureStation(r2,3),/station|evidence/i);
});
test('with a station, participant IDs are the two-digit station plus four unambiguous characters, all distinct',async()=>{
 const r=mk();ensureStation(r,7);const ids=await generate(r,await experiment(r),200);
 assert.equal(ids.length,200);assert.equal(new Set(ids).size,200);
 for(const id of ids)assert.match(id,/^07[A-HJ-NP-Z2-9]{4}$/,id);
});
test('station numbers are zero-padded and can be two digits',async()=>{
 const a=mk(),b=mk();ensureStation(a,3);ensureStation(b,42);
 assert.match((await generate(a,await experiment(a),1))[0],/^03[A-HJ-NP-Z2-9]{4}$/);
 assert.match((await generate(b,await experiment(b),1))[0],/^42[A-HJ-NP-Z2-9]{4}$/);
});
test('IDs typed in lower case, with spaces or with a hyphen are accepted at join',async()=>{
 const r=mk();ensureStation(r,7);const [id]=await generate(r,await experiment(r),1);
 for(const typed of [id.toLowerCase(),`${id.slice(0,2)}-${id.slice(2)}`,` ${id.slice(0,2)} ${id.slice(2).toLowerCase()} `]){
  const res=await call(r,'POST','/join',{id:typed},false);assert.equal(res.status,200,`${typed}: ${JSON.stringify(res.body).slice(0,120)}`);}
});
test('an unknown short ID is still refused',async()=>{
 const r=mk();ensureStation(r,7);await generate(r,await experiment(r),1);
 assert.notEqual((await call(r,'POST','/join',{id:'07ZZZZ'},false)).status,200);
});
test('without a station, existing behaviour is unchanged (long IDs still issued and valid)',async()=>{
 const r=mk();const [id]=await generate(r,await experiment(r),1);assert.match(id,/^P[0-9A-F]{32}$/);
 assert.equal((await call(r,'POST','/join',{id},false)).status,200);
});
test('the export manifest carries the station',async()=>{
 const r=mk();ensureStation(r,7);const e=await experiment(r);await generate(r,e,1);
 const res=await call(r,'GET',`/export/${e.id}/collection`);
 assert.equal(res.status,200,JSON.stringify(res.body)?.slice(0,200));
 const text=res.buffer.toString('latin1');const m=text.match(/"device": (\{[^}]*\})/);
 assert.ok(m,'manifest device block found in the export');const device=JSON.parse(m[1]);assert.equal(device.station,7);assert.equal(device.deviceId,readDevice(r).deviceId);
});

// Repeated classroom sessions on one Surface share one participant roster, so uniqueness must hold across them.
import crypto from 'node:crypto';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const session = async (r, n) => (await call(r, 'POST', '/experiments', { name: 'S' + n, protocolVersion: 'classroom-between-subject-v1', classroomId: 'C' + n, classroomSessionId: 'C' + n + '-1', assignedCondition: n % 2 ? 'button' : 'threshold', capturesMin: 1, capturesMax: 1, obstacleCount: 2 })).body;
test('IDs are unique across several classroom sessions on the same Surface', async () => {
  const r = mk(); ensureStation(r, 7); const all = [];
  for (let n = 1; n <= 4; n += 1) all.push(...await generate(r, await session(r, n), 150));
  assert.equal(all.length, 600); assert.equal(new Set(all).size, 600);
});
test('a random draw that collides with an ID from an earlier session is rejected and redrawn, never reused', async () => {
  const r = mk(); ensureStation(r, 7); const e1 = await session(r, 1); const [first] = await generate(r, e1, 1);
  const asBytes = id => Buffer.from([...id.slice(2)].map(ch => ALPHABET.indexOf(ch)));
  const real = crypto.randomBytes; let calls = 0;
  crypto.randomBytes = n => (++calls === 1 ? asBytes(first) : real(n));
  let e2; try { e2 = await session(r, 2); const [second] = await generate(r, e2, 1); assert.notEqual(second, first); assert.match(second, /^07[A-HJ-NP-Z2-9]{4}$/); assert.ok(calls >= 2, 'the colliding draw was seen and redrawn'); }
  finally { crypto.randomBytes = real; }
  const listed = [...(await call(r, 'GET', `/participants?experimentId=${e2.id}`)).body.participants, ...(await call(r, 'GET', `/participants?experimentId=${e1.id}`)).body.participants].map(p => p.id);
  assert.equal(listed.length, 2); assert.equal(new Set(listed).size, 2);
});
test('legitimate resume: joining the same ID again keeps one participant and issues nothing new', async () => {
  const r = mk(); ensureStation(r, 7); const e = await session(r, 1); const [id] = await generate(r, e, 1);
  const before = (await call(r, 'GET', `/participants?experimentId=${e.id}`)).body.participants.length;
  for (let i = 0; i < 3; i += 1) assert.equal((await call(r, 'POST', '/join', { id: i === 1 ? id.toLowerCase() : id }, false)).status, 200);
  const after = (await call(r, 'GET', `/participants?experimentId=${e.id}`)).body.participants;
  assert.equal(after.length, before); assert.equal(after.filter(p => p.id === id).length, 1);
});
test('the Surface keeps its station for later sessions and a second station can never issue the same ID', async () => {
  const a = mk(), b = mk(); ensureStation(a, 7); ensureStation(b, 8);
  const ids = [...await generate(a, await session(a, 1), 100), ...await generate(b, await session(b, 1), 100)];
  assert.equal(new Set(ids).size, 200); assert.ok(ids.slice(0, 100).every(i => i.startsWith('07')) && ids.slice(100).every(i => i.startsWith('08')));
});

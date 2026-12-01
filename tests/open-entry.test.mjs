import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dispatchStudyRequest} from '../server/study-api.mjs';
process.env.EMG_ADMIN_PIN='classroom-test-only';
const roots=[];
const root=()=>{const p=fs.mkdtempSync(path.join(os.tmpdir(),'open-entry-'));roots.push(p);return p;};
test.after(()=>{for(const p of roots)fs.rmSync(p,{recursive:true,force:true});});
const call=(r,method,url,body={},admin=true)=>{const u=new URL(url,'http://local');return dispatchStudyRequest(r,{method,pathname:u.pathname,searchParams:u.searchParams,headers:admin?{'x-admin-pin':process.env.EMG_ADMIN_PIN}:{},body});};
const setup=async(r,count=3,test_=true)=>{
  const e=(await call(r,'POST','/experiments',{name:'Open entry',protocolVersion:'classroom-between-subject-v1',classroomId:'CLASS-1',classroomSessionId:'MEETING-1',assignedCondition:'button'})).body;
  const g=await call(r,'POST','/participants/generate',{experimentId:e.id,count,isTestParticipant:test_});
  assert.equal(g.status,201,JSON.stringify(g));return g.body.participants;
};
test('open entry is off by default and admin-only to switch',async()=>{
  const r=root();await setup(r);
  assert.equal((await call(r,'GET','/entry',{},false)).body.open,false);
  assert.equal((await call(r,'POST','/entry/claim',{},false)).status,403);
  assert.equal((await call(r,'POST','/entry/open',{open:true},false)).status,401);
  assert.equal((await call(r,'POST','/entry/open',{open:true})).body.open,true);
  assert.equal((await call(r,'GET','/entry',{},false)).body.open,true);
});
test('claims hand out each issued ID once, in order, then run out',async()=>{
  const r=root(),ps=await setup(r,3);await call(r,'POST','/entry/open',{open:true});
  const got=[];for(let i=0;i<3;i++){const c=await call(r,'POST','/entry/claim',{},false);assert.equal(c.status,200);got.push(c.body.id);}
  assert.deepEqual(got,ps.map(p=>p.id).sort());assert.equal(new Set(got).size,3);
  assert.equal((await call(r,'POST','/entry/claim',{},false)).status,409);
});
test('a claimed ID joins normally, lookup reports its state, started IDs cannot be released, unstarted ones can',async()=>{
  const r=root();await setup(r,2);await call(r,'POST','/entry/open',{open:true});
  const a=(await call(r,'POST','/entry/claim',{},false)).body.id,b=(await call(r,'POST','/entry/claim',{},false)).body.id;
  assert.equal((await call(r,'POST','/entry/lookup',{id:a},false)).body.state,'new');
  assert.equal((await call(r,'POST','/join',{id:a},false)).status,200);
  assert.equal((await call(r,'POST','/entry/lookup',{id:a.toLowerCase()},false)).body.state,'in progress');
  assert.equal((await call(r,'POST','/entry/lookup',{id:'ZZ99'},false)).status,404);
  assert.equal((await call(r,'POST','/entry/release',{id:a})).status,409);
  assert.equal((await call(r,'POST','/entry/release',{id:b},false)).status,401);
  assert.equal((await call(r,'POST','/entry/release',{id:b})).body.released,b);
  assert.equal((await call(r,'POST','/entry/claim',{},false)).body.id,b);   // released ID is handed out again
  const list=(await call(r,'GET','/entry/claims')).body.claims;assert.equal(list.length,2);
});
test('real (non-test) IDs are handed out before test IDs',async()=>{
  const r=root();const e=(await call(r,'POST','/experiments',{name:'Mixed',protocolVersion:'classroom-between-subject-v1',classroomId:'CLASS-1',classroomSessionId:'MEETING-1',assignedCondition:'button'})).body;
  const t=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0];
  const real=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1})).body.participants[0];
  await call(r,'POST','/entry/open',{open:true});
  assert.equal((await call(r,'POST','/entry/claim',{},false)).body.id,real.id);
  assert.equal((await call(r,'POST','/entry/claim',{},false)).body.id,t.id);
});

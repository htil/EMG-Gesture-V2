// Defect 2 regression (pre-existing since a47e1cc): after the official lock, a fresh resting setup (reconnect recovery
// for Hold -> Redo resting setup -> Resume) was refused with 409. A rest changes neither the locked samples nor the model,
// so ONLY rest records may be saved after the lock; everything else stays locked. Disposable store, SYNTHETIC data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dispatchStudyRequest} from '../server/study-api.mjs';
import {practiceFixture,prepareMeasured,points} from './support/classroom-backend-fixture.mjs';
import {restCalibration} from '../src/app/study/frozenCalibration.mjs';
process.env.EMG_ADMIN_PIN='classroom-test-only';
const roots=[];test.after(()=>{for(const r of roots)fs.rmSync(r,{recursive:true,force:true});});
const call=(r,method,url,body={},admin=true)=>{const u=new URL(url,'http://local');return dispatchStudyRequest(r,{method,pathname:u.pathname,searchParams:u.searchParams,headers:admin?{'x-admin-pin':process.env.EMG_ADMIN_PIN}:{},body});};
async function lockedParticipant(){
 const r=fs.mkdtempSync(path.join(os.tmpdir(),'defect2-'));roots.push(r);
 const e=(await call(r,'POST','/experiments',{name:'Defect2',protocolVersion:'classroom-between-subject-v1',classroomId:'D2',classroomSessionId:'D2M',assignedCondition:'button',capturesMin:1,capturesMax:1,obstacleCount:2})).body;
 const p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0];
 const j=(await call(r,'POST','/join',{id:p.id})).body,c=(...a)=>call(r,...a);
 await prepareMeasured(c,j);            // posts rest, samples, LOCK, official training, official run
 return {r,p,j,c,f:practiceFixture(j)};
}
const freshRest=(f,id)=>{const rest={...f.rest,id,createdAt:5e5,points:points(500000,10000)};rest.calibration=restCalibration(rest);return rest;};

test('a fresh rest taken after the official lock (reconnect recovery) is accepted',async()=>{
 const {c,p,f}=await lockedParticipant();
 const res=await c('POST','/practice',{id:p.id,record:freshRest(f,'rest-after-lock')});
 assert.equal(res.status,200,`today: ${res.status} ${JSON.stringify(res.body)}`);
});
test('GUARD: after the lock, a practice CAPTURE is still refused',async()=>{
 const {c,p,f}=await lockedParticipant();
 const res=await c('POST','/practice',{id:p.id,record:{...f.captures[0],id:'late-capture'}});
 assert.equal(res.status,409);
});
test('GUARD: after the lock, practice training / game / completion records are still refused',async()=>{
 const {c,p,f}=await lockedParticipant();
 for(const rec of [{...f.training,id:'late-training'},{...f.game,id:'late-game'},{...f.completed,id:'late-completed'}]){
  assert.equal((await c('POST','/practice',{id:p.id,record:rec})).status,409,rec.kind);}
});
test('GUARD: after the lock, new measured samples are still refused',async()=>{
 const {c,p,j}=await lockedParticipant();
 const res=await c('POST','/collection',{id:p.id,items:[{kind:'sample',record:{participantId:j.participantId,experimentId:j.experimentId,generation:j.generation,round:j.round,sessionId:j.sessionId,condition:j.condition,classroom:j.classroom,purpose:'measured',sampleId:'late-sample',attemptId:'late-attempt',gestureId:'wrist-up'}}]});
 assert.notEqual(res.status,200);
});

const snapshot=(r,pid)=>{const out={};const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else out[path.relative(r,p)]=fs.readFileSync(p,'utf8');}};walk(r);return out;};
test('a post-lock rest adds exactly one new rest file: lock, samples, model and every earlier record are byte-identical',async()=>{
 const {r,c,p,f}=await lockedParticipant();const before=snapshot(r,p.id);
 assert.equal((await c('POST','/practice',{id:p.id,record:freshRest(f,'rest-after-lock')})).status,200);
 const after=snapshot(r,p.id);
 const added=Object.keys(after).filter(k=>!(k in before));
 assert.equal(added.length,1,JSON.stringify(added));assert.match(added[0],/practice[\\/].*rest-after-lock/);
 for(const k of Object.keys(before))assert.equal(after[k],before[k],'unchanged: '+k);
});
test('a saved post-lock rest is immutable and idempotent; an altered resend is refused',async()=>{
 const {c,p,f}=await lockedParticipant();const rest=freshRest(f,'rest-after-lock');
 assert.equal((await c('POST','/practice',{id:p.id,record:rest})).status,200);
 assert.equal((await c('POST','/practice',{id:p.id,record:rest})).status,200,'identical retry');
 const altered={...rest,points:rest.points.map((q,i)=>i===3?{...q,value:q.value+1}:q)};
 assert.equal((await c('POST','/practice',{id:p.id,record:altered})).status,409);
});
test('a post-lock rest that is invalid, from another participant scope, or with a forged calibration is refused',async()=>{
 const {c,p,f}=await lockedParticipant();
 const forged={...freshRest(f,'rest-forged')};forged.calibration={...forged.calibration,threshold:forged.calibration.threshold*2};
 assert.notEqual((await c('POST','/practice',{id:p.id,record:forged})).status,200);
 assert.notEqual((await c('POST','/practice',{id:p.id,record:{...freshRest(f,'rest-scope'),participantId:'PFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF'}})).status,200);
});
test('after a post-lock rest the lock still refuses everything else',async()=>{
 const {c,p,f}=await lockedParticipant();
 assert.equal((await c('POST','/practice',{id:p.id,record:freshRest(f,'rest-after-lock')})).status,200);
 assert.equal((await c('POST','/practice',{id:p.id,record:{...f.captures[0],id:'late-capture2'}})).status,409);
 assert.equal((await c('POST','/practice',{id:p.id,record:{...f.completed,id:'late-completed2'}})).status,409);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {dispatchStudyRequest} from '../server/study-api.mjs';
import {practiceFixture,postPractice,points} from './support/classroom-backend-fixture.mjs';
import {syntheticCaptureTiming} from './support/classroom-instrumentation-fixture.mjs';
process.env.EMG_ADMIN_PIN='classroom-test-only';
const roots=[];
const root=()=>{const p=fs.mkdtempSync(path.join(os.tmpdir(),'classroom-redo-'));roots.push(p);return p;};
test.after(()=>{for(const p of roots)fs.rmSync(p,{recursive:true,force:true});});
const call=(r,method,url,body={},admin=true)=>{const u=new URL(url,'http://local');return dispatchStudyRequest(r,{method,pathname:u.pathname,searchParams:u.searchParams,headers:admin?{'x-admin-pin':process.env.EMG_ADMIN_PIN}:{},body});};
const create=(r,extra={})=>call(r,'POST','/experiments',{name:'Synthetic classroom',protocolVersion:'classroom-between-subject-v1',classroomId:'CLASS-1',classroomSessionId:'MEETING-1',assignedCondition:'button',...extra});

// Study regression: a participant who trains, then deletes an example and records a replacement could never rejoin.
// recoverPracticeDecision() revalidated the EARLIER training record against the FINAL set of retained examples and the
// server answered 400 "Training/game needs all retained practice samples." on every join.
test('rejoin works after examples were deleted and re-recorded following training', async () => {
  const r=root(),e=(await create(r)).body;
  const p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0];
  const j=(await call(r,'POST','/join',{id:p.id})).body,f=practiceFixture(j),c=(...args)=>call(r,...args),post=record=>postPractice(c,j,record);
  let t=1000;const at=record=>({...record,createdAt:(t+=1000)});   // strictly increasing creation times, as a real browser produces
  await post(at(f.rest));
  for(const x of f.captures) await post(at(x));
  await post(at(f.training));                                       // model 1 trained on capture-0..3
  assert.equal((await call(r,'POST','/join',{id:p.id})).status,200);
  await post(at({...f.base,id:'removed-1',kind:'removed',referenceId:'capture-0',points:[]}));
  const triggeredAt=70000,completedAt=72000;
  const replacement={...f.captures[0],id:'capture-4',captureAttemptId:'capture-attempt-4',triggeredAt,completedAt,points:points(triggeredAt,1950)};
  replacement.captureTiming=syntheticCaptureTiming({triggeredAt,recordingStartedAt:replacement.points[0].time,recordingEndedAt:completedAt,firstCrossingAt:null},j.condition);
  await post(at(replacement));
  const sampleIds=['capture-1','capture-2','capture-3','capture-4'];
  await post(at({...f.training,id:'practice-model-2',sampleIds,startedAt:80000,finishedAt:81000}));
  const again=await call(r,'POST','/join',{id:p.id});
  assert.equal(again.status,200,JSON.stringify(again.body));
  assert.equal(again.body.protocolState.practice.status,'in_progress');
  // the participant is not left half-published: a second join is just as healthy
  assert.equal((await call(r,'POST','/join',{id:p.id})).status,200);
});

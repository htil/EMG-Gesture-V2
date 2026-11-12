import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {dispatchStudyRequest} from '../server/study-api.mjs';
import {practiceFixture,postPractice,prepareMeasured} from './support/classroom-backend-fixture.mjs';
process.env.EMG_ADMIN_PIN='classroom-test-only';
const roots=[];
const root=()=>{const p=fs.mkdtempSync(path.join(os.tmpdir(),'classroom-backend-'));roots.push(p);return p;};
test.after(()=>{for(const p of roots)fs.rmSync(p,{recursive:true,force:true});});
const call=(r,method,url,body={},admin=true)=>{const u=new URL(url,'http://local');return dispatchStudyRequest(r,{method,pathname:u.pathname,searchParams:u.searchParams,headers:admin?{'x-admin-pin':process.env.EMG_ADMIN_PIN}:{},body});};
const create=(r,extra={})=>call(r,'POST','/experiments',{name:'Synthetic classroom',protocolVersion:'classroom-between-subject-v1',classroomId:'CLASS-1',classroomSessionId:'MEETING-1',assignedCondition:'button',...extra});

test('classroom configuration has portable fingerprint, separate persisted tables and immutable class assignment',async()=>{
 const r=root(),r2=root();await call(r,'GET','/device');
 const old=Object.fromEntries(['experiments.csv','participants.csv','rounds.csv'].map(n=>[n,fs.readFileSync(path.join(r,n),'utf8')]));
 const a=await create(r);assert.equal(a.status,201,JSON.stringify(a));const c=a.body.classroom;
 assert.equal(c.counts.measuredExamplesPerGesture,6);assert.equal(c.counts.measuredGameTrials,10);assert.equal(c.captureDurationMs,2000);
 assert.equal(c.counts.practiceExamplesPerGesture,2);assert.equal(c.counts.practiceGameTrials,6);assert.match(c.configurationDigest,/^[a-f0-9]{64}$/);
 const b=await create(r2);assert.equal(b.status,201);assert.equal(c.setupFingerprint,b.body.classroom.setupFingerprint);assert.notEqual(c.configurationDigest,b.body.classroom.configurationDigest);
 assert.equal((await create(r,{assignedCondition:'threshold'})).status,409);
 assert.equal((await create(r,{classroomId:''})).status,400);
 assert.equal((await create(r,{obstacleCount:3})).status,400);
 assert.equal((await create(r,{introductionUrl:'http://unsafe'})).status,400);
 assert.equal((await call(r,'GET','/experiments')).body.experiments[0].classroom.configurationDigest,c.configurationDigest);
 for(const [n,bytes] of Object.entries(old))assert.equal(fs.readFileSync(path.join(r,n),'utf8'),bytes,n);
});

test('classroom IDs inherit condition, freeze config, and join owns stable round/practice scope',async()=>{
 const r=root(),e=(await create(r)).body;
 const patch=await call(r,'PATCH',`/experiments/${e.id}`,{obstacleCount:2,capturesMin:1,capturesMax:1});assert.equal(patch.status,200,JSON.stringify(patch));
 const g=await call(r,'POST','/participants/generate',{experimentId:e.id,count:2});assert.equal(g.status,201,JSON.stringify(g));
 const [p,q]=g.body.participants;assert.match(p.id,/^P[0-9A-F]{32}$/);assert.notEqual(p.id,q.id);assert.equal(p.condition,'button');assert.equal(q.condition,'button');assert.equal(p.classroom.counts.measuredGameTrials,2);
 assert.equal((await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,assignment:'balanced'})).status,409);
 assert.equal((await call(r,'PATCH',`/participants/${p.id}`,{condition:'threshold'})).status,409);
 assert.equal((await call(r,'PATCH',`/experiments/${e.id}`,{capturesMin:3,capturesMax:3})).status,409);
 const a=await call(r,'POST','/join',{id:p.id});assert.equal(a.status,200,JSON.stringify(a));const j=a.body;
 assert.match(j.sessionId,/^[a-f0-9-]{36}$/);assert.equal(j.protocolState.sessionId,j.sessionId);assert.equal(j.protocolState.practice.status,'required');assert.ok(j.protocolState.practice.attemptId);
 assert.equal(j.officialSequence.length,2);assert.equal(j.practiceSequence.length,6);assert.equal(j.practiceSequence.filter(x=>x==='wrist-up').length,3);
 const b=(await call(r,'POST','/join',{id:p.id})).body;assert.equal(b.sessionId,j.sessionId);assert.deepEqual(b.protocolState.practice,j.protocolState.practice);assert.deepEqual(b.practiceSequence,j.practiceSequence);
 const old=fs.readFileSync(path.join(r,'participants.csv'),'utf8');assert.equal(old.split('\n').filter(Boolean).length,1);
 fs.unlinkSync(path.join(r,'device.json'));assert.equal((await call(r,'POST','/join',{id:p.id})).status,409);assert.equal(fs.existsSync(path.join(r,'device.json')),false);
});

test('researcher entry decision is typed, authorized, durable and never skips saved rest',async()=>{
 const r=root(),e=(await create(r)).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body;
 const scope={id:p.id,sessionId:j.sessionId,generation:1,round:1,condition:'button'},decision={...scope,action:'skip',reason:'Researcher entry decision'};
 assert.equal((await call(r,'POST','/protocol/practice/decision',decision,false)).status,401);
 const s=await call(r,'POST','/protocol/practice/decision',decision);assert.equal(s.status,200,JSON.stringify(s));assert.equal(s.body.practice.status,'skipped');assert.equal(s.body.practice.reason,decision.reason);
 assert.deepEqual((await call(r,'POST','/protocol/practice/decision',decision)).body,s.body);
 assert.equal((await call(r,'POST','/protocol/practice/decision',{...decision,action:'invent'})).status,400);
 assert.equal((await call(r,'POST','/protocol/practice/decision',{...decision,sessionId:'stale'})).status,409);
 assert.equal((await call(r,'POST','/protocol/lock',{...scope,sampleIds:[],revisionId:'no-rest'})).status,409);
 const a=(await call(r,'POST','/join',{id:p.id})).body;assert.equal(a.protocolState.practice.status,'skipped');
});

test('flow5 saved rest and two examples each have exact ACK, immutable retries and stable admitted attempt',async()=>{
 const r=root(),e=(await create(r)).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,f=practiceFixture(j),c=(...args)=>call(r,...args);
 const post=record=>postPractice(c,j,record);
 await post(f.rest);await post(f.rest);
 assert.equal((await c('POST','/practice',{id:p.id,record:{...f.rest,attemptId:'unissued'}})).status,409);
 assert.equal((await c('POST','/practice',{id:p.id,record:{...f.rest,classroom:{...j.classroom,deviceId:'other'}}})).status,409);
 for(const capture of f.captures)await post(capture);
 const records=(await c('GET','/practice/'+p.id)).body.records;assert.equal(records.length,5);assert.equal(records[0].purpose,'practice');assert.ok(records.every(x=>x.classroom.configurationDigest===j.classroom.configurationDigest));
 const resumed=(await c('POST','/join',{id:p.id})).body;assert.equal(resumed.protocolState.practice.status,'in_progress');assert.equal(resumed.protocolState.practice.attemptId,j.protocolState.practice.attemptId);
 assert.equal((await c('POST','/protocol/practice/decision',{id:p.id,sessionId:j.sessionId,generation:1,round:1,condition:'button',action:'skip',reason:'Too late'})).status,409);
 const changed=structuredClone(f.captures[0]);changed.points[0].value+=1;assert.equal((await c('POST','/practice',{id:p.id,record:changed})).status,409);
});

test('flow5 exact4 temporary training and full balanced6 game is required for durable completion',async()=>{
 const r=root(),e=(await create(r)).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,f=practiceFixture(j),c=(...args)=>call(r,...args),post=record=>postPractice(c,j,record);
 await post(f.rest);for(const x of f.captures)await post(x);
 assert.equal((await c('POST','/practice',{id:p.id,record:{...f.training,sampleIds:f.training.sampleIds.slice(1)}})).status,400);
 await post(f.training);
 for(const change of [g=>g.outcomes.pop(),g=>g.trialSequence[0]=g.trialSequence[0]==='wrist-up'?'wrist-down':'wrist-up',g=>g.runOwner.modelRevisionId='untrained',g=>g.outcomes[0].recordingEndedAt--,g=>g.expectedTrialCount=20,g=>g.purpose='measured']){
  const g=structuredClone(f.game);change(g);const a=await c('POST','/practice',{id:p.id,record:g});assert.ok(a.status>=400,JSON.stringify(a));
 }
 await post(f.game);await post(f.game);await post(f.completed);await post(f.completed);
 const a=(await c('POST','/join',{id:p.id})).body;assert.equal(a.protocolState.practice.status,'completed');assert.equal(a.protocolState.practice.gameId,f.game.id);
 const records=(await c('GET','/practice/'+p.id)).body.records;const game=records.find(x=>x.kind==='game');assert.deepEqual(game.runOwner,f.game.runOwner);assert.deepEqual(game.trialSequence,j.practiceSequence);assert.equal(game.expectedTrialCount,6);
 assert.equal(a.runs.length,0);assert.equal(a.restored?.trials.length??0,0);assert.equal(a.protocolState.lock,null);
 const extra={...f.training,id:'late-model'};assert.equal((await c('POST','/practice',{id:p.id,record:extra})).status,409);assert.equal((await c('GET','/practice/'+p.id)).body.records.length,8);
});

test('configured measured quota and balanced count retain strict model/context/owner guards',async()=>{
 const r=root(),e=(await create(r,{capturesMin:1,capturesMax:1,obstacleCount:2})).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,c=(...args)=>call(r,...args);
 const f=await prepareMeasured(c,j);
 for(const mutate of [x=>x.expectedTrialCount=20,x=>x.runOwner.deviceId='wrong',x=>x.purpose='practice',x=>x.outcomes[0].recordingEndedAt--]){const bad=structuredClone(f.run);mutate(bad);assert.equal((await c('POST','/collection',{id:p.id,items:[{kind:'run',record:bad}]})).status,409);}
 await f.ok('POST','/collection',{id:p.id,items:[{kind:'run',record:f.run},{kind:'checkpoint',record:{...f.scope,stage:'results',trials:f.trials}}]});
 const progress={id:p.id,...f.scope,trials:f.trials},result=await f.ok('POST','/progress',progress);assert.equal(result.body.status,'completed');
 const restored=(await c('POST','/join',{id:p.id})).body;assert.equal(restored.status,'completed');assert.equal(restored.runs[0].expectedTrialCount,2);assert.deepEqual(restored.runs[0].runOwner,f.run.runOwner);
 assert.deepEqual((await c('POST','/progress',progress)).body,result.body);
});

test('same-condition next round binds sealed source, persists not_required and rejects stale writers',async()=>{
 const r=root(),e=(await create(r,{capturesMin:1,capturesMax:1,obstacleCount:2})).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,c=(...args)=>call(r,...args);
 const f=await prepareMeasured(c,j);await f.ok('POST','/collection',{id:p.id,items:[{kind:'run',record:f.run},{kind:'checkpoint',record:{...f.scope,stage:'results',trials:f.trials}}]});await f.ok('POST','/progress',{id:p.id,...f.scope,trials:f.trials});
 const done=(await c('POST','/join',{id:p.id})).body,request={id:p.id,experimentId:e.id,generation:1,condition:'button',fromRound:1,fromSessionId:j.sessionId,requestId:'next-1',finalizationReceiptDigest:done.finalizationReceiptDigest};
 const response=await f.ok('POST','/protocol/next-round',request),next=(await c('POST','/join',{id:p.id})).body;
 assert.equal(next.round,2);assert.equal(next.condition,'button');assert.notEqual(next.sessionId,j.sessionId);assert.deepEqual(next.classroom,j.classroom);assert.equal(next.protocolState.practice.status,'not_required');assert.ok(next.protocolState.practice.attemptId);assert.equal(next.restored.trials.length,0);
 assert.deepEqual((await c('POST','/protocol/next-round',request)).body,response.body);
 assert.equal((await c('POST','/collection',{id:p.id,items:[f.contexts[0]]})).status,200);
 const changed=structuredClone(f.contexts[0]);changed.record.context.points[0].raw+=1;assert.equal((await c('POST','/collection',{id:p.id,items:[changed]})).status,409);
 assert.equal((await c('POST','/save-alert',{id:p.id,...f.scope,active:true})).status,409);
 const g=await prepareMeasured(c,next);await g.ok('POST','/collection',{id:p.id,items:[{kind:'run',record:g.run},{kind:'checkpoint',record:{...g.scope,stage:'results',trials:g.trials}}]});await g.ok('POST','/progress',{id:p.id,...g.scope,trials:g.trials});
 assert.equal((await c('POST','/join',{id:p.id})).body.status,'completed');
 assert.deepEqual((await c('POST','/protocol/next-round',request)).body,response.body);assert.equal((await c('POST','/join',{id:p.id})).body.round,2);
});

test('real export manifest carries portable config, device and full round/trial lineage with file hashes',async()=>{
 const r=root(),e=(await create(r,{capturesMin:1,capturesMax:1,obstacleCount:2})).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,c=(...args)=>call(r,...args);
 const f=await prepareMeasured(c,j);await f.ok('POST','/collection',{id:p.id,items:[{kind:'run',record:f.run},{kind:'checkpoint',record:{...f.scope,stage:'results',trials:f.trials}}]});await f.ok('POST','/progress',{id:p.id,...f.scope,trials:f.trials});
 const zip=await c('GET',`/export/${e.id}/collection`);assert.equal(zip.status,200,JSON.stringify(zip.body));const entries=new Map();for(let at=0;zip.buffer.readUInt32LE(at)===0x04034b50;){const size=zip.buffer.readUInt32LE(at+18),n=zip.buffer.readUInt16LE(at+26),x=zip.buffer.readUInt16LE(at+28),start=at+30+n+x;entries.set(zip.buffer.subarray(at+30,at+30+n).toString(),zip.buffer.subarray(start,start+size));at=start+size;}
 assert.ok(entries.has('classroom-export-manifest.json'));const manifest=JSON.parse(entries.get('classroom-export-manifest.json'));
 assert.equal(manifest.schemaVersion,1);assert.match(manifest.exportId,/^[a-f0-9-]{36}$/);assert.equal(manifest.device.deviceId,j.classroom.deviceId);assert.equal(manifest.classrooms[0].setupFingerprint,j.classroom.setupFingerprint);assert.equal(manifest.participants[0].participantId,p.id);assert.equal(manifest.participants[0].rounds[0].sessionId,j.sessionId);assert.equal(manifest.participants[0].rounds[0].practice.status,'skipped');
 for(const file of manifest.files)assert.equal(file.sha256,crypto.createHash('sha256').update(entries.get(file.name)).digest('hex'));
 const lineage=JSON.parse(entries.get('classroom-lineage.json'));assert.equal(lineage.samples[0].classroom.deviceId,j.classroom.deviceId);assert.equal(lineage.runs[0].expectedTrialCount,2);assert.deepEqual(lineage.runs[0].runOwner,f.run.runOwner);
 const dir=process.env.EMG_CLASSROOM_EVIDENCE_DIR;if(dir){fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'classroom-export.zip'),zip.buffer);fs.writeFileSync(path.join(dir,'classroom-export-manifest.json'),JSON.stringify(manifest,null,2));}
});

test('legacy creation keeps original generation normalization while classroom writes preserve old bytes',async()=>{
 const r=root(),legacy=(await call(r,'POST','/experiments',{name:'Legacy baseline',protocolVersion:'legacy-fixed-v1'})).body;
 assert.equal((await call(r,'POST','/participants/generate',{experimentId:legacy.id,count:1,assignment:'button',isTestParticipant:true})).status,201);
 const csv=fs.readFileSync(path.join(r,'participants.csv'),'utf8').trim().split('\n'),keys=csv[0].split(','),row=csv[1].split(',');assert.equal(row[keys.indexOf('generation')],'1');
 const files=['experiments.csv','participants.csv','rounds.csv'],before=files.map(n=>fs.readFileSync(path.join(r,n),'utf8'));
 const e=(await create(r)).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1})).body.participants[0];await call(r,'POST','/join',{id:p.id});
 files.forEach((n,i)=>assert.equal(fs.readFileSync(path.join(r,n),'utf8'),before[i],n));
});

test('classroom corrupt frozen settings cannot fall back to mutable defaults',async()=>{
 const r=root(),e=(await create(r)).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1})).body.participants[0];
 const file=path.join(r,'classroom-participants.json'),rows=JSON.parse(fs.readFileSync(file));const frozen=JSON.parse(rows[0].frozen_settings);frozen.captures_max='2';rows[0].frozen_settings=JSON.stringify(frozen);fs.writeFileSync(file,JSON.stringify(rows));
 assert.equal((await call(r,'POST','/join',{id:p.id})).status,409);
});

test('saved official retry cannot sanitize a conflicting purpose or missing classroom identity',async()=>{
 const r=root(),e=(await create(r,{capturesMin:1,capturesMax:1,obstacleCount:2})).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,c=(...args)=>call(r,...args);
 const f=await prepareMeasured(c,j);const post=run=>c('POST','/collection',{id:p.id,items:[{kind:'run',record:run}]});assert.equal((await post(f.run)).status,200);
 assert.equal((await post(f.run)).status,200,'exact retry is acknowledged');
 for(const [i,mutate] of [x=>x.purpose='practice',x=>delete x.classroom,x=>x.expectedTrialCount=20,x=>x.runOwner.classroomId='other'].entries()){const bad=structuredClone(f.run);mutate(bad);assert.equal((await post(bad)).status,409,'mutation '+i);}
});

test('flow5 readback fails closed on corrupt archived record and allows new rest after completion',async()=>{
 const r=root(),e=(await create(r)).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,f=practiceFixture(j),c=(...args)=>call(r,...args),post=record=>postPractice(c,j,record);
 for(const x of [f.rest,...f.captures,f.training,f.game,f.completed])await post(x);
 const rest={...f.rest,id:'rest-reconnect'};const {restCalibration}=await import('../src/app/study/frozenCalibration.mjs');rest.calibration=restCalibration(rest);await post(rest);assert.equal((await c('POST','/join',{id:p.id})).body.protocolState.practice.status,'completed');
 fs.writeFileSync(path.join(r,'sessions',p.id,'collection',j.sessionId,'practice','bad.json'),'{');assert.equal((await c('GET','/practice/'+p.id)).status,409);assert.equal((await c('POST','/practice',{id:p.id,record:rest})).status,409);
});

test('device identity persists, label is admin-only, ID cannot be patched',async()=>{
 const r=root();let a=await call(r,'GET','/device');assert.equal(a.status,200,JSON.stringify(a));
 assert.match(a.body.device.deviceId,/^[0-9a-f-]{36}$/);const id=a.body.device.deviceId;
 assert.equal((await call(r,'GET','/device',{},false)).status,401);
 assert.equal((await call(r,'PATCH','/device',{label:'Surface 01'})).status,200);
 const b=await call(r,'GET','/device');assert.equal(b.body.device.deviceId,id);assert.equal(b.body.device.label,'Surface 01');
 assert.equal((await call(r,'PATCH','/device',{deviceId:'replacement'})).status,400);
});

test('classroom runs cannot be saved through the legacy /runs endpoint (it is not part of the export lineage)',async()=>{
 const r=root(),e=(await create(r,{capturesMin:1,capturesMax:1,obstacleCount:2})).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,c=(...args)=>call(r,...args);
 const f=await prepareMeasured(c,j);
 const legacy=await c('POST','/runs',{id:p.id,run:f.run});
 assert.equal(legacy.status,409,'legacy endpoint must fail closed for classroom participants');assert.match(legacy.body.error,/collection/i);
 await f.ok('POST','/collection',{id:p.id,items:[{kind:'run',record:f.run}]}); // the supported path still works
 const zip=await c('GET',`/export/${e.id}/collection`);assert.equal(zip.status,200);
});

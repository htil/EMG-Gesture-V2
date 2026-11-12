// Evaluation-data instrumentation: trial windows, prediction diagnostics, capture timing, software/classifier config.
// Real dispatcher, disposable stores, SYNTHETIC data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {dispatchStudyRequest} from '../server/study-api.mjs';
import {practiceFixture,postPractice,prepareMeasured} from './support/classroom-backend-fixture.mjs';
import {instrumentRun,syntheticCaptureTiming} from './support/classroom-instrumentation-fixture.mjs';
process.env.EMG_ADMIN_PIN='classroom-test-only';
const roots=[];
const root=()=>{const p=fs.mkdtempSync(path.join(os.tmpdir(),'classroom-instr-'));roots.push(p);return p;};
test.after(()=>{for(const p of roots)fs.rmSync(p,{recursive:true,force:true});});
const call=(r,method,url,body={},admin=true)=>{const u=new URL(url,'http://local');return dispatchStudyRequest(r,{method,pathname:u.pathname,searchParams:u.searchParams,headers:admin?{'x-admin-pin':process.env.EMG_ADMIN_PIN}:{},body});};
const create=(r,extra={})=>call(r,'POST','/experiments',{name:'Synthetic instr',protocolVersion:'classroom-between-subject-v1',classroomId:'CLASS-I',classroomSessionId:'MEETING-I',assignedCondition:'threshold',capturesMin:1,capturesMax:1,obstacleCount:2,...extra});
const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
async function measured(opts={}){
 const r=root(),e=(await create(r)).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,c=(...a)=>call(r,...a);
 const f=await prepareMeasured(c,j,opts);
 const post=run=>c('POST','/collection',{id:p.id,items:[{kind:'run',record:run}]});
 return {r,e,p,j,c,f,post};
}
const stored=(m)=>{const runs=JSON.parse(fs.readFileSync(path.join(m.r,'sessions',m.p.id+'-runs.json'),'utf8'));return runs.find(x=>x.id===m.f.run.id);};

test('measured run with full evidence is stored verbatim with a server-computed window hash and exported in the lineage',async()=>{
 const m=await measured();assert.equal((await m.post(m.f.run)).status,200);
 const run=stored(m);
 assert.equal(run.instrumentation.schemaVersion,1);assert.equal(run.instrumentation.classifier.k,3);assert.equal(run.instrumentation.software.client.commit.length,40);
 for(const [i,o] of run.outcomes.entries()){
  const src=m.f.run.outcomes[i];
  assert.deepEqual(o.evaluationWindow.points,src.evaluationWindow.points,'raw 2s samples retained exactly');
  assert.equal(o.evaluationWindow.sampleCount,o.evaluationWindow.points.length);
  assert.deepEqual(o.evaluationWindow,src.evaluationWindow,'stored window is byte-identical to what the client sent');
  assert.equal(run.evaluationHashes[i].pointsSha256,sha(JSON.stringify(o.evaluationWindow.points.map(p=>[p.time,p.raw]))),'server hash over canonical [time,raw] pairs');
  assert.equal(run.evaluationHashes[i].attemptId,o.attemptId);
  assert.deepEqual(o.diagnostics.nearestNeighbors,src.diagnostics.nearestNeighbors);assert.equal(o.diagnostics.supportMargin,42.1);
 }
 const zip=await m.c('GET',`/export/${m.e.id}/collection`);assert.equal(zip.status,200);
 const entries=new Map();for(let at=0;zip.buffer.readUInt32LE(at)===0x04034b50;){const size=zip.buffer.readUInt32LE(at+18),n=zip.buffer.readUInt16LE(at+26),x=zip.buffer.readUInt16LE(at+28),st=at+30+n+x;entries.set(zip.buffer.subarray(at+30,at+30+n).toString(),zip.buffer.subarray(st,st+size));at=st+size;}
 const lineage=JSON.parse(entries.get('classroom-lineage.json'));
 assert.deepEqual(lineage.runs[0].outcomes[0].evaluationWindow,run.outcomes[0].evaluationWindow);assert.deepEqual(lineage.runs[0].instrumentation,run.instrumentation);
 assert.equal(lineage.samples[0].captureTiming.mode,'threshold');
 const manifest=JSON.parse(entries.get('classroom-export-manifest.json'));assert.ok(manifest.software?.server,'export manifest names the server software');
 assert.match(manifest.software.server.commit,/^([0-9a-f]{40}|unknown)$/);
});

test('exact retry is acknowledged; any change to a retained window, diagnostic or instrumentation is refused as immutable',async()=>{
 const m=await measured();assert.equal((await m.post(m.f.run)).status,200);assert.equal((await m.post(m.f.run)).status,200);
 for(const [name,mutate] of [
  ['window point',x=>{x.outcomes[0].evaluationWindow.points[3].raw+=1;}],
  ['diagnostic margin',x=>{x.outcomes[1].diagnostics.supportMargin=1;}],
  ['classifier k',x=>{x.instrumentation.classifier.k=5;}],
  ['software commit',x=>{x.instrumentation.software.client.commit='f'.repeat(40);}],
 ]){const bad=structuredClone(m.f.run);mutate(bad);assert.equal((await m.post(bad)).status,409,name);}
 assert.deepEqual(stored(m).outcomes[0].evaluationWindow.points,m.f.run.outcomes[0].evaluationWindow.points,'stored evidence unchanged by refused retries');
});

const invalid=[
 ['missing instrumentation',x=>{delete x.instrumentation;}],
 ['unsupported instrumentation schema',x=>{x.instrumentation.schemaVersion=2;}],
 ['classifier config missing k',x=>{delete x.instrumentation.classifier.k;}],
 ['missing window on a predicted trial',x=>{delete x.outcomes[0].evaluationWindow;}],
 ['null window on a predicted trial',x=>{x.outcomes[0].evaluationWindow=null;}],
 ['window count disagrees with points',x=>{x.outcomes[0].evaluationWindow.sampleCount+=1;}],
 ['window not 2000ms',x=>{x.outcomes[0].evaluationWindow.endedAt+=1;}],
 ['window start differs from recordingStartedAt',x=>{const w=x.outcomes[0].evaluationWindow;w.startedAt+=1;w.endedAt+=1;}],
 ['point outside the window',x=>{x.outcomes[0].evaluationWindow.points.push({time:x.outcomes[0].evaluationWindow.endedAt,raw:1});x.outcomes[0].evaluationWindow.sampleCount+=1;}],
 ['non-finite raw sample',x=>{x.outcomes[0].evaluationWindow.points[2].raw=null;}],
 ['time goes backwards',x=>{const p=x.outcomes[0].evaluationWindow.points;[p[4],p[5]]=[p[5],p[4]];}],
 ['window cue differs from the trial cue',x=>{x.outcomes[0].evaluationWindow.cueAt+=5;}],
 ['missing diagnostics',x=>{delete x.outcomes[1].diagnostics;}],
 ['diagnostic prediction contradicts the outcome',x=>{x.outcomes[1].diagnostics.predictedGestureId='wrist-up';x.outcomes[1].predictedGestureId=null;x.outcomes[1].result='unknown';}],
 ['diagnostics with a non-numeric distance',x=>{x.outcomes[0].diagnostics.nearestNeighbors[0].distance='near';}],
 ['unknown diagnostics status',x=>{x.outcomes[0].diagnostics.status='maybe';}],
];
for(const [name,mutate] of invalid)test(`refuses and stores nothing: ${name}`,async()=>{
 const m=await measured({instrument:false});const bad=structuredClone(m.f.run);instrumentRun(bad);mutate(bad);
 const res=await m.post(bad);assert.ok([400,409].includes(res.status),`${name}: ${res.status} ${JSON.stringify(res.body)}`);
 assert.equal(fs.existsSync(path.join(m.r,'sessions',m.p.id+'-runs.json'))?JSON.parse(fs.readFileSync(path.join(m.r,'sessions',m.p.id+'-runs.json'),'utf8')).length:0,0,'nothing stored');
});

test('a recording_failure trial may carry no window or diagnostics, and is still preserved',async()=>{
 const m=await measured({instrument:false});const run=structuredClone(m.f.run);
 Object.assign(run.outcomes[1],{result:'recording_failure',predictedGestureId:null,predictedGestureName:null});
 instrumentRun(run);const res=await m.post(run);
 // the pre-existing indexed-timing rules still apply; only the evidence is explicit null
 assert.equal(res.status,200,JSON.stringify(res.body));assert.equal(stored(m).outcomes[1].evaluationWindow,null);assert.equal(stored(m).outcomes[1].diagnostics,null);
 assert.equal(stored(m).outcomes[1].result,'recording_failure');
});

test('trial-count and duplicate-trial protections still hold with evidence attached',async()=>{
 const m=await measured({instrument:false});
 const missing=structuredClone(m.f.run);missing.outcomes.pop();instrumentRun(missing);assert.equal((await m.post(missing)).status,409,'complete run missing a trial');
 const dup=structuredClone(m.f.run);dup.outcomes[1]=structuredClone(dup.outcomes[0]);instrumentRun(dup);assert.equal((await m.post(dup)).status,409,'duplicate trial index/attempt');
 const other=structuredClone(m.f.run);other.runOwner.classroomId='other';instrumentRun(other);assert.equal((await m.post(other)).status,409,'scope conflict');
});

test('measured samples must carry capture timing that matches their own anchors',async()=>{
 const m=await measured({stopBeforeSamples:true});
 const base=m.f.samples[0];
 const mk=(id,mut)=>{const s=structuredClone(base);s.sampleId=id;s.attemptId='att-'+id;mut(s);return s;};
 const post=s=>m.c('POST','/collection',{id:m.p.id,items:[{kind:'sample',record:s}]});
 for(const [name,mut] of [
  ['missing timing',s=>{delete s.captureTiming;}],
  ['mode contradicts condition',s=>{s.captureTiming=syntheticCaptureTiming(s,'button');}],
  ['threshold onset differs from firstCrossingAt',s=>{s.captureTiming.thresholdOnsetAt+=7;}],
  ['recording start differs',s=>{s.captureTiming.recordingStartedAt+=1;}],
  ['threshold sample claims a button press',s=>{s.captureTiming.buttonPressedAt=1;}],
 ]){const res=await post(mk('bad-'+name.replace(/\W/g,''),mut));assert.ok([400,409].includes(res.status),`${name}: ${res.status} ${JSON.stringify(res.body)}`);}
 const good=await post(mk('good-timing',s=>{}));assert.equal(good.status,200,JSON.stringify(good.body));
});

test('button-condition timing keeps press, countdown start/end and trigger; ordering is enforced',async()=>{
 const r=root(),e=(await create(r,{assignedCondition:'button'})).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,c=(...a)=>call(r,...a);
 const f=await prepareMeasured(c,j,{stopBeforeSamples:true});const base=f.samples[0];
 const mk=(id,mut)=>{const s=structuredClone(base);s.sampleId=id;s.attemptId='att-'+id;mut(s);return s;};
 const post=s=>c('POST','/collection',{id:p.id,items:[{kind:'sample',record:s}]});
 assert.equal((await post(mk('ok-b',s=>{}))).status,200);
 assert.ok([400,409].includes((await post(mk('bad-order',s=>{s.captureTiming.countdownEndedAt=s.captureTiming.countdownStartedAt-1;}))).status),'countdown cannot end before it starts');
 assert.ok([400,409].includes((await post(mk('bad-null',s=>{s.captureTiming.buttonPressedAt=null;}))).status),'button samples need a press time');
 const samplesDir=path.join(r,'sessions',p.id,'collection');const file=fs.readdirSync(samplesDir,{recursive:true}).find(n=>String(n).endsWith('ok-b.json'));
 assert.equal(JSON.parse(fs.readFileSync(path.join(samplesDir,file),'utf8')).captureTiming.countdownMs,3000);
});

test('practice game requires the same evidence and keeps it through readback',async()=>{
 const r=root(),e=(await create(r)).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,c=(...a)=>call(r,...a);
 const f=practiceFixture(j);for(const x of [f.rest,...f.captures,f.training])await postPractice(c,j,x);
 const bare=practiceFixture(j,{instrument:false}).game;
 assert.ok([400,409].includes((await c('POST','/practice',{id:p.id,record:bare})).status),'practice game without evidence refused');
 const noWindow=structuredClone(f.game);noWindow.outcomes[2].evaluationWindow=null;
 assert.ok([400,409].includes((await c('POST','/practice',{id:p.id,record:noWindow})).status),'practice trial without its window refused');
 await postPractice(c,j,f.game);await postPractice(c,j,f.completed);
 const back=(await c('GET','/practice/'+p.id)).body.records.find(x=>x.kind==='game');
 assert.equal(back.outcomes.length,6);assert.deepEqual(back.outcomes.map(o=>o.evaluationWindow.points.length),f.game.outcomes.map(o=>o.evaluationWindow.points.length));
 assert.ok(back.evaluationHashes.every(h=>/^[0-9a-f]{64}$/.test(h.pointsSha256))&&back.evaluationHashes.length===6);
 assert.ok(back.outcomes.every((o,i)=>o.diagnostics.nearestNeighbors.length===3));
 for(const [i,o] of back.outcomes.entries()){assert.deepEqual(o.evaluationWindow,f.game.outcomes[i].evaluationWindow);assert.deepEqual(o.diagnostics,f.game.outcomes[i].diagnostics);}
 assert.equal(back.instrumentation.classifier.type,'knn');
 assert.equal((await c('POST','/practice',{id:p.id,record:f.game})).status,200,'exact retry acknowledged');
});

test('legacy (non-classroom) game runs are unaffected by the new requirements',async()=>{
 const r=root();
 const made=await call(r,'POST','/experiments',{name:'Legacy baseline',protocolVersion:'legacy-fixed-v1'});
 assert.equal(made.status,201,JSON.stringify(made.body));assert.notEqual(made.body.protocolVersion,'classroom-between-subject-v1');
 const g=await call(r,'POST','/participants/generate',{experimentId:made.body.id,count:1,assignment:'button',isTestParticipant:true});assert.equal(g.status,201,JSON.stringify(g.body));
 const join=await call(r,'POST','/join',{id:g.body.participants[0].id});assert.equal(join.status,200);assert.equal(join.body.classroom,undefined,'legacy join carries no classroom evidence requirements');
});

test('recording_failure must state null evidence explicitly (omission is refused, not silently accepted)',async()=>{
 const m=await measured({instrument:false});const run=structuredClone(m.f.run);
 Object.assign(run.outcomes[1],{result:'recording_failure',predictedGestureId:null,predictedGestureName:null});instrumentRun(run);delete run.outcomes[1].evaluationWindow;
 assert.equal((await m.post(run)).status,409);
});

test('practice captures carry validated capture timing too; omission or a mismatch is refused',async()=>{
 const r=root(),e=(await create(r)).body,p=(await call(r,'POST','/participants/generate',{experimentId:e.id,count:1,isTestParticipant:true})).body.participants[0],j=(await call(r,'POST','/join',{id:p.id})).body,c=(...a)=>call(r,...a);
 const f=practiceFixture(j);await postPractice(c,j,f.rest);
 const send=rec=>c('POST','/practice',{id:p.id,record:rec});
 const none=structuredClone(f.captures[0]);delete none.captureTiming;assert.equal((await send(none)).status,409);
 const skew=structuredClone(f.captures[0]);skew.captureTiming.thresholdOnsetAt=(skew.captureTiming.thresholdOnsetAt??0)+9;skew.captureTiming.recordingStartedAt+=1;assert.equal((await send(skew)).status,409);
 assert.equal((await send(f.captures[0])).status,200);
 const back=(await c('GET','/practice/'+p.id)).body.records.find(x=>x.id===f.captures[0].id);
 assert.equal(back.captureTiming.mode,'threshold');assert.equal(back.captureTiming.thresholdOnsetAt,f.captures[0].firstCrossingAt);
 assert.equal((await send(f.captures[0])).status,200,'exact retry acknowledged');
});

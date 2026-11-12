import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const load=async()=>{const b=await build({entryPoints:[new URL('../src/app/study/practiceArchive.ts',import.meta.url).pathname],bundle:true,platform:'node',format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text+'\n//'+Math.random()).toString('base64'))};
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}};
const rest={id:'rest',kind:'rest',flowVersion:5,participantId:'P1',experimentId:'E1',sessionId:'S1',generation:1,round:1,condition:'button',attemptId:'A1',points:[],createdAt:1,settings:{segmentDurationMs:2000,preTriggerWindowMs:0,countdownMs:0,activityThreshold:.6}};
test('flow5 failed head survives fresh module; durable write precedes POST and exact ACK/readback precedes deletion',async()=>{
 globalThis.localStorage=store();const submitted=[];let fail=true;const records=[];
 globalThis.fetch=async(url,init)=>{if(init?.method==='POST'){const r=JSON.parse(init.body).record;assert.ok([...Object.values(JSON.parse(localStorage.getItem('emg-practice-durable-v5')))].length);submitted.push(r);if(fail)return {ok:false,json:async()=>({error:'rejected historical scope'})};records.push(r);return {ok:true,json:async()=>({id:r.id})}}return {ok:true,json:async()=>({records})}};
 const {PracticeArchive}=await load();const a=new PracticeArchive(rest,()=>{});const capture=a.record('capture',{id:'capture',points:[{time:1,value:2}]});await a.enqueue(capture);
 assert.ok(localStorage.getItem('emg-practice-durable-v5'),'pending bytes persisted before first send');
 const {whenPracticeSaved}=await load();assert.equal(typeof whenPracticeSaved,'function');await assert.rejects(whenPracticeSaved(),/rejected historical scope/);
 fail=false;await whenPracticeSaved();assert.deepEqual(submitted,[capture,capture,capture]);
 const journal=JSON.parse(localStorage.getItem('emg-practice-durable-v5'));assert.deepEqual(journal.pending,[]);assert.deepEqual(journal.records,[capture]);
});
test('storage refusal prevents SEND, retains the original payload, and retry persists before sending',async()=>{
 const {PracticeArchive}=await load();const storage=store();globalThis.localStorage={...storage,setItem(){throw new Error('disk quota')}};
 let sends=0;const records=[];globalThis.fetch=async(url,init)=>{if(init?.method==='POST'){sends++;const r=JSON.parse(init.body).record;records.push(r);return {ok:true,json:async()=>({id:r.id})}}return {ok:true,json:async()=>({records})}};
 const a=new PracticeArchive(rest,()=>{});const r=a.record('event',{id:'storage-event'});await a.enqueue(r);
 assert.equal(sends,0);assert.equal(a.pending[0]?.id,r.id);assert.match(a.error,/disk quota/);
 globalThis.localStorage=storage;await a.barrier();assert.equal(sends,1);assert.deepEqual(records,[r]);
});
test('flow5 rehearsal uses two per gesture and six game trials while measured snapshot is untouched',async()=>{
 const {rehearsalSession}=await load();const measured={protocolVersion:'classroom-between-subject-v1',capturesMin:6,capturesMax:6,capturesPerRound:6,obstacleCount:10,trials:[{id:'measured'}],runs:[]};const rehearsal=rehearsalSession(measured);
 assert.equal(rehearsal.capturesMax,2);assert.equal(rehearsal.obstacleCount,6);assert.deepEqual(rehearsal.trials,[]);assert.equal(measured.trials[0].id,'measured');
});
test('fresh module restores only server-owned practice attempt using durable checkpoint and exact server evidence',async()=>{
 globalThis.localStorage=store();const b=await build({entryPoints:[new URL('../src/app/study/durablePractice.ts',import.meta.url).pathname],bundle:true,platform:'node',format:'esm',write:false});const d=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
 const measured={participantId:'P1',experimentId:'E1',sessionId:'S1',generation:1,round:1,condition:'button',protocolVersion:'classroom-between-subject-v1',protocolState:{practice:{status:'in_progress',attemptId:'A1'}},trials:[],runs:[],capturesMin:6,capturesMax:6};
 d.savePracticeCheckpoint(rest,{...measured,stage:'review',trials:[{id:'c1',gestureId:'wrist-up'}],modelRevisionId:null});
 globalThis.fetch=async()=>({ok:true,json:async()=>({records:[rest,{...rest,id:'c1',kind:'capture',gestureId:'wrist-up',points:[{time:1,value:2}]}]})});
 const {restorePracticeAttempt}=await load();assert.equal(typeof restorePracticeAttempt,'function');const restored=await restorePracticeAttempt(measured,()=>{});
 assert.equal(restored.rest.id,'rest');assert.equal(restored.session.stage,'review');assert.equal(restored.session.trials[0].id,'c1');assert.deepEqual(measured.trials,[]);
 assert.equal(await restorePracticeAttempt({...measured,sessionId:'NEW'},()=>{}),null);
});
test('uncertain completion retry after fresh module keeps the original completion identity and payload',async()=>{
 globalThis.localStorage=store();globalThis.fetch=async()=>({ok:false,json:async()=>({error:'offline'})});
 const {PracticeArchive}=await load();const a=new PracticeArchive(rest,()=>{});assert.equal(typeof a.completion,'function');const first=a.completion({sampleIds:['c1'],trainingId:'temp',gameId:'practice-game'});await a.enqueue(first);
 const {PracticeArchive:B}=await load();const second=new B(rest,()=>{}).completion({sampleIds:['changed'],trainingId:'different'});assert.deepEqual(second,first);
});
test('entry practice barrier cancels only UI observer while underlying exact save continues',async()=>{
 globalThis.localStorage=store();let release;const gate=new Promise(r=>release=r);const records=[];globalThis.fetch=async(url,init)=>{if(init?.method==='POST'){const record=JSON.parse(init.body).record;await gate;records.push(record);return {ok:true,json:async()=>({id:record.id})}}return {ok:true,json:async()=>({records})}};
 const {PracticeArchive,whenPracticeSaved}=await load();const a=new PracticeArchive(rest,()=>{});void a.enqueue(a.record('event',{id:'late'}));
 const owner=new AbortController();const observer=whenPracticeSaved(owner.signal);owner.abort(new Error('entry observer timed out'));let result='pending';observer.then(()=>result='resolved',()=>result='cancelled');await new Promise(r=>setImmediate(r));assert.equal(result,'cancelled');
 release();await whenPracticeSaved();assert.deepEqual(JSON.parse(localStorage.getItem('emg-practice-durable-v5')).pending,[]);
});
export {rest,load,store};

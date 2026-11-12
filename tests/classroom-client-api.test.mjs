import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({stdin:{contents:`export * from './src/app/study/api'; export {pickSession} from './src/app/study/ParticipantGate'; export {repeatRoundAvailable} from './src/app/study/roundTransition';`,resolveDir:new URL('../',import.meta.url).pathname},bundle:true,platform:'node',format:'esm',write:false});
const api = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}};
const classroom={schemaVersion:1,deviceId:'device',classroomId:'class',classroomSessionId:'meeting',assignedCondition:'button',configurationId:'config',configurationDigest:'digest',counts:{practiceExamplesPerGesture:2,practiceGameTrials:6,measuredExamplesPerGesture:6,measuredGameTrials:10},captureDurationMs:2000,introductionUrl:null};
const session={protocolVersion:'classroom-between-subject-v1',classroom,participantId:'P1',experimentId:'E1',sessionId:'server-session',generation:1,round:1,condition:'button',manualTrigger:true,capturesMin:6,capturesMax:6,capturesPerRound:6,obstacleCount:10,startingLives:3,stage:'capture',unlockedThrough:'capture',trials:[],runs:[],protocolState:{sessionId:'server-session',generation:1,visit:1,condition:'button',practice:{status:'required',attemptId:'issued',sessionId:'server-session',generation:1,round:1,condition:'button'}}};
test('classroom load preserves authoritative nested scope and rejects malformed snapshots rather than legacy fallback',()=>{
 globalThis.localStorage=store();globalThis.sessionStorage=store();
 localStorage.setItem('emg-study-session',JSON.stringify(session));
 assert.deepEqual(api.loadClientSession()?.classroom,classroom);
 for(const change of [{classroom:undefined},{classroom:{...classroom,counts:{...classroom.counts,measuredGameTrials:3}}},{sessionId:undefined},{condition:'threshold'},{obstacleCount:20}]){
  localStorage.setItem('emg-study-session',JSON.stringify({...session,...change}));assert.equal(api.loadClientSession(),null,JSON.stringify(change));
 }
});
test('device and researcher-decision clients send only intended scoped fields without persisting researcher secrets',async()=>{
 const calls=[];globalThis.fetch=async(path,init)=>{calls.push({path,init});return {ok:true,status:200,text:async()=>JSON.stringify({})}};
 assert.equal(typeof api.getDeviceIdentity,'function');
 await api.getDeviceIdentity('1234');await api.updateDeviceIdentity('1234','Surface A');
 await api.decideGesturePractice(session,'1234','skip','researcher exception');
 assert.equal(calls[0].path,'/api/study/device');
 assert.deepEqual(JSON.parse(calls[1].init.body),{label:'Surface A'});
 assert.deepEqual(JSON.parse(calls[2].init.body),{id:'P1',sessionId:'server-session',generation:1,round:1,condition:'button',action:'skip',reason:'researcher exception'});
 assert.equal(calls[2].init.headers.get('x-admin-pin'),'1234');
 assert.equal(localStorage.getItem('emg-admin-pin'),null);
});
test('join binds first practice to server dataset and freezes cloned configuration instead of merging another local scope',()=>{
 const joined={...session,practiceSequence:['wrist-up','wrist-down','wrist-down','wrist-up','wrist-up','wrist-down']};
 const selected=api.pickSession(joined,{...session,sessionId:'stale-session',trials:[{id:'stale'}]});
 assert.equal(selected.sessionId,'server-session');assert.deepEqual(selected.trials,[]);assert.deepEqual(selected.classroom,classroom);
 joined.classroom={...classroom,counts:{...classroom.counts,measuredGameTrials:12}};
 assert.equal(selected.classroom.counts.measuredGameTrials,10);
 assert.throws(()=>api.pickSession({...joined,sessionId:undefined,protocolState:undefined},null),/classroom|authoritative/i);
});
test('submitted classroom rounds expose explicit same-condition repeat only with server receipt',()=>{
 const complete={...session,repeatRoundsVersion:1,status:'completed',stage:'done',canStartNextRound:true,finalizationReceiptDigest:'receipt'};assert.equal(api.repeatRoundAvailable(complete),true);assert.equal(api.repeatRoundAvailable({...complete,finalizationReceiptDigest:null}),false);
 const p={status:'not_required',at:1,sessionId:session.sessionId,generation:1,round:1,condition:'button'};assert.equal(api.practiceDisposition({...session,protocolState:{practice:p}})?.status,'not_required');
});
test('classroom authoritative restore cannot cross dataset scope or omit issued practice scope',()=>{
 assert.throws(()=>api.pickSession({...session,restored:{generation:1,round:1,sessionId:'OTHER'}},null),/scope|authoritative/i);
 assert.throws(()=>api.pickSession({...session,protocolState:{generation:1,condition:'button',sessionId:session.sessionId,visit:1,practice:{status:'required',sessionId:'OTHER',generation:1,round:1,condition:'button',attemptId:'issued'}}},null),/scope|practice/i);
});
export {classroom,session};

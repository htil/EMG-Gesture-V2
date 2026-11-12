import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {dispatchStudyRequest} from '../../server/study-api.mjs';
import {syntheticWindow,syntheticDiagnostics} from './classroom-instrumentation-fixture.mjs';
const require=createRequire(import.meta.url), React=require('react'),{act,create}=require('react-test-renderer');
const root=new URL('../../',import.meta.url).pathname;
const text=n=>typeof n==='string'?n:(n.children??[]).map(text).join('');
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};};
async function mount(t,condition='button',{gate=false,captures=6,trials=10}={}) {
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'emg-classroom-client-mounted-'));
 const pin=crypto.randomBytes(20).toString('hex');process.env.EMG_ADMIN_PIN=pin;
 const call=(method,pathname,body={},admin=false)=>dispatchStudyRequest(data,{method,pathname,body,headers:admin?{'x-admin-pin':pin}:{},searchParams:new URLSearchParams()});
 const created=await call('POST','/experiments',{name:'Synthetic classroom client fixture',protocolVersion:'classroom-between-subject-v1',classroomId:'class-'+condition,classroomSessionId:'meeting',assignedCondition:condition,repetitions:1,capturesMin:captures,capturesMax:captures,obstacleCount:trials},true);
 assert.equal(created.status,201,JSON.stringify(created));assert.equal(created.body.protocolVersion,'classroom-between-subject-v1','backend must implement actual classroom protocol; legacy fallback is not integration evidence');const experiment=created.body;
 const generated=await call('POST','/participants/generate',{experimentId:experiment.id,count:1,assignment:condition,isTestParticipant:true},true);
 assert.equal(generated.status,201,JSON.stringify(generated));const p=generated.body.participants[0];
 const response=await call('POST','/join',{id:p.id});assert.equal(response.status,200,JSON.stringify(response));const joined=response.body;
 const session={...joined,sessionId:joined.sessionId,updatedAt:1,stage:'capture',unlockedThrough:'capture',modelRevisionId:null,trials:[],runs:[],pendingReplacements:[],openCapture:null,trainingRun:null};
 const f={data,call,experiment,pin};
 globalThis.localStorage=storage();globalThis.sessionStorage=storage();localStorage.setItem('emg-study-session',JSON.stringify(session));
 const original=Date.now;let now=100000;Date.now=()=>now;
 const timers=new Map();let serial=0;const set=(fn,ms,repeat)=>{const id=++serial;timers.set(id,{fn,at:now+Math.max(ms,1),ms:Math.max(ms,1),repeat});return id;};
 globalThis.window={addEventListener(){},removeEventListener(){},setInterval:(f,ms)=>set(f,ms,true),setTimeout:(f,ms)=>set(f,ms,false),clearInterval:id=>timers.delete(id),clearTimeout:id=>timers.delete(id)};
 // useSignalSource's Mock timer uses unqualified setInterval.
 const oi=globalThis.setInterval,oc=globalThis.clearInterval;globalThis.setInterval=window.setInterval;globalThis.clearInterval=window.clearInterval;
 const writes=[];let saveGate=null;
 globalThis.fetch=async(url,init)=>{const body=init?.body?JSON.parse(init.body):{};if(init?.method==='POST'){writes.push({url,body});if(saveGate && body.record?.kind==='rest')await saveGate;}
 const res=await f.call(init?.method??'GET',url.replace('/api/study',''),body,new Headers(init?.headers).get('x-admin-pin')===pin);return {status:res.status,ok:res.status<400,json:async()=>res.body,text:async()=>JSON.stringify(res.body)};};
 const bundle=await build({stdin:{contents:`export {default} from './src/app/study/StudySession'; export {default as Gate} from './src/app/study/ParticipantGate';export {submitGameRun} from './src/app/study/gameHandoff';export {whenCollectionSaved} from './src/app/study/collection';export {whenPracticeSaved} from './src/app/study/practiceArchive'`,resolveDir:root},bundle:true,platform:'node',format:'cjs',jsx:'automatic',write:false,logLevel:'silent',plugins:[{name:'visuals',setup(b){
 b.onResolve({filter:/^react(?:\/jsx-runtime)?$/},a=>({path:require.resolve(a.path),external:true}));
 b.onResolve({filter:/^(react-router|lucide-react|recharts)$|\/(ganglion|GameScreen|DarkSelect|SampleGraphPanel)$/},a=>({path:a.path,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},a=>{
 if(a.path==='react-router')return {contents:`export const useNavigate=()=>()=>{};`};
 if(a.path.endsWith('ganglion'))return {contents:`export const isWebBluetoothAvailable=()=>false;export const connectGanglion=()=>{throw Error('No physical hardware in synthetic fixture')};`};
 if(a.path==='lucide-react'||a.path==='recharts')return {contents:`import React from 'react';const L=({children})=>React.createElement('visual',null,children);export {L as Activity,L as ArrowRight,L as Check,L as CircleDot,L as Hand,L as Pause,L as Play,L as Radio,L as Trash2,L as Waves,L as Area,L as AreaChart,L as CartesianGrid,L as Line,L as LineChart,L as ReferenceArea,L as ReferenceLine,L as ResponsiveContainer,L as XAxis,L as YAxis};`};
 return {contents:`import React from 'react';export default p=>React.createElement('${a.path.split('/').at(-1).toLowerCase()}-fixture',p);`};
 });}}]});
 const loadModule=()=>{const m=new Module(root+'tests/classroom-client-mounted.cjs');m.paths=require.resolve.paths('react');m._compile(bundle.outputFiles[0].text,root+'tests/classroom-client-mounted.cjs');return m;};let m=loadModule();
 let renderer;const settle=async fn=>act(async()=>{await fn?.();for(let i=0;i<30;i++)await Promise.resolve();});await settle(()=>{renderer=create(React.createElement(gate?m.exports.Gate:m.exports.default));});
 const button=label=>renderer.root.findAllByType('button').find(n=>text(n).trim()===label||n.props['aria-label']===label);
 // Mock journeys explicitly choose test input when the actual source controls mount.
 const chooseMock=async()=>{if(!gate&&button('Mock')&&!button('Start mock stream')&&!button('Pause stream'))await settle(()=>button('Mock').props.onClick());};
 const click=async label=>{const b=button(label);assert.ok(b,'button '+label);assert.equal(!!b.props.disabled,false,label+' enabled');await settle(()=>b.props.onClick());if(label==='Back to capture')await chooseMock();};
 const advance=async ms=>{for(let end=now+ms;now<end;){now=Math.min(now+50,end);await settle(()=>{for(const [id,v]of [...timers])if(v.at<=now){if(v.repeat)v.at=now+v.ms;else timers.delete(id);v.fn();}});}};
 t.after(async()=>{await settle(()=>renderer.unmount());
  // Drain this mount's own async work against ITS server/storage before the next test swaps the globals.
  await advance(3000);await Promise.race([m.exports.whenCollectionSaved().catch(()=>{}),new Promise(r=>setImmediate(r))]);await advance(500);
  fs.rmSync(data,{recursive:true,force:true});Date.now=original;globalThis.setInterval=oi;globalThis.clearInterval=oc;});
 await advance(50);await chooseMock();
 return {...f,p,whenSaved:()=>m.exports.whenCollectionSaved(),whenPracticeSaved:()=>m.exports.whenPracticeSaved(),emitGame:handoff=>settle(()=>m.exports.submitGameRun({...handoff,outcomes:handoff.outcomes.map(o=>o.result==='recording_failure'||o.evaluationWindow!==undefined?o:{...o,evaluationWindow:syntheticWindow(o),diagnostics:syntheticDiagnostics(o)})})),get renderer(){return renderer;},click,button,advance,writes,settle,switchParticipant:async(next,{leave=true}={})=>{
  // Same app instance, module state, browser storage, fetch and server: what a real Surface does between participants.
  if(leave&&button('Leave'))await click('Leave');
  const exp=await call('POST','/experiments',{name:'Second synthetic classroom',protocolVersion:'classroom-between-subject-v1',classroomId:'class-'+next+'-2',classroomSessionId:'meeting-2',assignedCondition:next,repetitions:1,capturesMin:captures,capturesMax:captures,obstacleCount:trials},true);assert.equal(exp.status,201,JSON.stringify(exp));
  const gen=await call('POST','/participants/generate',{experimentId:exp.body.id,count:1,assignment:next,isTestParticipant:true},true);assert.equal(gen.status,201,JSON.stringify(gen));
  const q=gen.body.participants[0],jr=await call('POST','/join',{id:q.id});assert.equal(jr.status,200,JSON.stringify(jr));
  localStorage.setItem('emg-study-session',JSON.stringify({...jr.body,updatedAt:1,stage:'capture',unlockedThrough:'capture',modelRevisionId:null,trials:[],runs:[],pendingReplacements:[],openCapture:null,trainingRun:null}));
  await settle(()=>renderer.unmount());await settle(()=>{renderer=create(React.createElement(m.exports.default));});await advance(100);await chooseMock();
  return {p:q,joined:jr.body,experiment:exp.body};
},remount:async()=>{await settle(()=>renderer.unmount());await settle(()=>{renderer=create(React.createElement(m.exports.default));});await chooseMock();},showGate:async()=>{await settle(()=>renderer.unmount());await settle(()=>{renderer=create(React.createElement(m.exports.Gate));});},reload:async()=>{await settle(()=>renderer.unmount());m=loadModule();await settle(()=>{renderer=create(React.createElement(m.exports.default));});await advance(100);await chooseMock();},hold:promise=>{saveGate=promise;},read:async()=>(await f.call('GET','/practice/'+p.id)).body.records};
}
export {mount, text};

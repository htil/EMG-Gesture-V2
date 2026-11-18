import { validateRunEvidence } from './classroom-instrumentation.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export const CLASSROOM_PROTOCOL='classroom-between-subject-v1';
export const isClassroom=r=>r?.protocol_version===CLASSROOM_PROTOCOL;
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
export const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}':JSON.stringify(value);
const hash=value=>crypto.createHash('sha256').update(canonical(value)).digest('hex');
const review=c=>({protocolVersion:CLASSROOM_PROTOCOL,classroomId:c.classroomId,classroomSessionId:c.classroomSessionId,assignedCondition:c.assignedCondition,counts:c.counts,captureDurationMs:c.captureDurationMs,introductionUrl:c.introductionUrl});
export function classroomConfig(device,body){
 const text=(v,label)=>{if(typeof v!=='string'||!v.trim()||v!==v.trim()||v.length>120)fail(`${label} must be an explicit trimmed identifier (1–120 characters).`,400);return v;};
 const classroomId=text(body.classroomId,'classroomId'),classroomSessionId=text(body.classroomSessionId,'classroomSessionId');
 if(!['button','threshold'].includes(body.assignedCondition))fail('Explicit classroom assignedCondition required.',400);
 const quota=body.capturesMin??body.capturesPerRound??6,max=body.capturesMax??body.capturesPerRound??quota,count=body.obstacleCount??10;
 if(!Number.isInteger(quota)||quota<1||quota>20||max!==quota)fail('Exact measured quota must be an integer from 1 to 20.',400);
 if(!Number.isInteger(count)||count<2||count>200||count%2)fail('Measured game count must be even from 2 to 200.',400);
 if(body.repetitions!==undefined&&body.repetitions!==1)fail('Classroom protocol has one condition, not paired visits.',400);
 const url=body.introductionUrl??null;
 if(url!==null){try{if(typeof url!=='string'||new URL(url).protocol!=='https:')throw Error();}catch{fail('Introduction URL must use HTTPS.',400);}}
 const c={schemaVersion:1,deviceId:device.deviceId,classroomId,classroomSessionId,assignedCondition:body.assignedCondition,configurationId:crypto.randomUUID(),counts:{practiceExamplesPerGesture:2,practiceGameTrials:6,measuredExamplesPerGesture:quota,measuredGameTrials:count},captureDurationMs:2000,introductionUrl:url};
 c.setupFingerprint=hash(review(c));c.configurationDigest=hash(c);return c;
}
export function validateClassroomConfig(c,device){
 if(!c||c.deviceId!==device.deviceId||c.schemaVersion!==1||!uuid(c.configurationId))fail('Missing/corrupt classroom configuration.');
 const {configurationDigest,...payload}=c;
 if(hash(payload)!==configurationDigest||hash(review(c))!==c.setupFingerprint)fail('Classroom configuration digest mismatch.');
 classroomConfig(device,{...c,capturesMin:c.counts?.measuredExamplesPerGesture,capturesMax:c.counts?.measuredExamplesPerGesture,obstacleCount:c.counts?.measuredGameTrials});
 if(c.counts.practiceExamplesPerGesture!==2||c.counts.practiceGameTrials!==6||c.captureDurationMs!==2000)fail('Invalid fixed practice/timing configuration.');
 return c;
}
export function readClassroomTable(dataDir,name){const file=path.join(dataDir,`classroom-${name}.json`);if(!fs.existsSync(file))return [];try{const rows=JSON.parse(fs.readFileSync(file,'utf8'));if(!Array.isArray(rows))throw Error();return rows;}catch{fail(`Corrupt classroom ${name} table; manual recovery required.`);}}
export function balancedClassroomSequence(count){
 if(!Number.isInteger(count)||count<2||count>200||count%2)fail('Invalid balanced trial count.',400);
 // At most count steps. Choose only candidates that leave enough opposite
 // slots to separate the remaining labels, rather than rejection-sampling
 // exponentially unlikely long sequences. A fixed initial double excludes
 // pure alternation where feasible (count2 necessarily alternates).
 const remaining=[count/2,count/2],result=[];let last=-1,streak=0;
 const append=i=>{remaining[i]--;result.push(i?'wrist-down':'wrist-up');streak=i===last?streak+1:1;last=i;};
 const first=crypto.randomInt(2);append(first);if(count>2)append(first);
 while(result.length<count){
  const candidates=[0,1].filter(i=>{
    if(!remaining[i]||(i===last&&streak===3))return false;
    const r=[...remaining];r[i]--;const s=i===last?streak+1:1;
    return r[i]<=3*r[1-i]+(3-s)&&r[1-i]<=3*(r[i]+1);
  });
  if(!candidates.length)fail('Balanced sequence construction failed.');
  append(candidates[crypto.randomInt(candidates.length)]);
 }
 return result;
}
export function validateClassroomOwner(owner,participant,sessionId,modelRevisionId,purpose,attemptId){
 const c=participant.classroom,expected={participantId:participant.id,experimentId:participant.experiment_id,sessionId,generation:Number(participant.generation)||1,round:Number(participant.current_round),condition:participant.condition,modelRevisionId,purpose,configurationDigest:c.configurationDigest,deviceId:c.deviceId,classroomId:c.classroomId,classroomSessionId:c.classroomSessionId,...(purpose==='practice'?{practiceAttemptId:attemptId}:{})};
 if(canonical(owner)!==canonical(expected))fail('Immutable game launch ownership mismatch.');
}
export function validateClassroomGame(run,participant,sequence,purpose,modelRevisionId,attemptId){
 const count=purpose==='practice'?6:participant.classroom.counts.measuredGameTrials;
 if(run.protocolVersion!==CLASSROOM_PROTOCOL||run.purpose!==purpose||run.expectedTrialCount!==count||canonical(run.trialSequence??run.officialSequence)!==canonical(sequence)||!Array.isArray(sequence)||sequence.length!==count)fail('Frozen classroom count/sequence/purpose metadata required.');
 validateClassroomOwner(run.runOwner,participant,run.sessionId,modelRevisionId,purpose,attemptId);
 if(!['complete','incomplete'].includes(run.completionStatus)||typeof run.runId!=='string'||run.runId!==run.id||!Number.isFinite(run.startedAt)||!Number.isFinite(run.endedAt)||run.endedAt<run.startedAt||!Array.isArray(run.outcomes)||run.outcomes.length>count||(run.completionStatus==='complete'&&run.outcomes.length!==count))fail('Full indexed classroom game metadata required.');
 for(const [i,o] of run.outcomes.entries()){
  if(o.trialIndex!==i+1||o.attemptId!==`${run.runId}:${i+1}`||o.expectedGestureId!==sequence[i]||!Number.isFinite(o.cueAt)||o.cueAt<run.startedAt||o.cueAt>run.endedAt)fail('Classroom trial identity/sequence mismatch.');
  if(o.result==='recording_failure')continue;
  if(!Number.isFinite(o.recordingStartedAt)||!Number.isFinite(o.recordingEndedAt)||o.recordingStartedAt<o.cueAt||o.recordingEndedAt-o.recordingStartedAt!==2000||o.recordingEndedAt>run.endedAt||!Number.isInteger(o.sampleCount)||o.sampleCount<2||!Number.isFinite(o.inferenceStartedAt)||!Number.isFinite(o.inferenceEndedAt)||o.inferenceStartedAt<o.recordingEndedAt||o.inferenceEndedAt<o.inferenceStartedAt||o.inferenceEndedAt>run.endedAt)fail('Sample-backed 2000ms classroom trial window required.');
 }
 validateRunEvidence(run);
 if(run.completionStatus==='complete'&&(run.streamReady!==true||(!['live','mock'].includes(run.signalSource))||(run.signalSource!=='live'&&participant.is_test_participant!=='true')))fail('Active live source required for classroom game.');
}
export function createClassroomExperiment(dataDir,body,experiments){
 const c=classroomConfig(readDevice(dataDir),body);
 if(experiments.some(e=>isClassroom(e)&&e.classroom.classroomId===c.classroomId&&e.classroom.assignedCondition!==c.assignedCondition))fail('Classroom condition conflicts with existing local assignment.');
 if(typeof body.name!=='string'||!body.name.trim())fail('Name the experiment.',400);
 const lives=body.startingLives??3;if(!Number.isInteger(lives)||lives<1||lives>10)fail('Lives must be from 1 to 10.',400);
 return {id:'EXP-'+crypto.randomUUID(),protocol_version:CLASSROOM_PROTOCOL,name:body.name.trim(),repetitions:'1',captures_per_round:String(c.counts.measuredExamplesPerGesture),captures_min:String(c.counts.measuredExamplesPerGesture),captures_max:String(c.counts.measuredExamplesPerGesture),obstacle_count:String(c.counts.measuredGameTrials),starting_lives:String(lives),status:'active',notes:String(body.notes??''),created_at:new Date().toISOString(),classroom:c,configurationLocked:false};
}
const uuid=value=>typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export function writeClassroomJson(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});const temp=`${file}.tmp`;fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n');fs.renameSync(temp,file);}
export function readDevice(dataDir){
 const file=path.join(dataDir,'device.json');
 if(fs.existsSync(file)){
  let d;try{d=JSON.parse(fs.readFileSync(file,'utf8'));}catch{fail('Corrupt device identity; manual recovery required.');}
  if(d?.schemaVersion!==1 || !uuid(d.deviceId) || typeof d.label!=='string' || !Number.isFinite(Date.parse(d.createdAt)) || (d.letter!==undefined&&!validLetter(d.letter)))fail('Invalid device identity; manual recovery required.');
  return d;
 }
 if(fs.existsSync(path.join(dataDir,'classroom-experiments.json')) || fs.existsSync(path.join(dataDir,'classroom-participants.json')))fail('Device identity missing with classroom evidence; manual recovery required.');
 const d={schemaVersion:1,deviceId:crypto.randomUUID(),label:'',createdAt:new Date().toISOString()};
 fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(file,JSON.stringify(d,null,2)+'\n',{flag:'wx'});return d;
}
export const validLetter=v=>typeof v==='string'&&/^[A-Z]$/.test(v);
// Letters X, Y and Z are reserved for rehearsal Surfaces; A-W are for real study Surfaces.
export const isRehearsalLetter=v=>v==='X'||v==='Y'||v==='Z';
// A Surface letter (A-Z) labels one Surface. It is set once, when the data folder is created, and never changes.
export function ensureSurfaceLetter(dataDir,letter){
 if(!validLetter(letter))fail('Surface letter must be a single capital letter from A to Z.',400);
 const file=path.join(dataDir,'device.json');
 const hasRecords=()=>fs.existsSync(path.join(dataDir,'classroom-experiments.json'))||fs.existsSync(path.join(dataDir,'classroom-participants.json'));
 if(!fs.existsSync(file)){
  if(hasRecords())fail('Device identity missing with classroom evidence; manual recovery required.');
  const d={schemaVersion:1,deviceId:crypto.randomUUID(),label:'',letter,createdAt:new Date().toISOString()};
  fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(file,JSON.stringify(d,null,2)+'\n',{flag:'wx'});return d;
 }
 const d=readDevice(dataDir);
 if(d.letter===letter)return d;
 if(d.letter!==undefined)fail(`This data folder belongs to Surface ${d.letter}, not Surface ${letter}. Use the matching folder or a new one.`);
 if(hasRecords())fail('This data folder already has classroom records and no Surface letter; a letter cannot be added now. Use a new data folder.');
 const next={...d,letter};writeClassroomJson(file,next);return next;
}
// Read-only: never creates device.json. Returns null when this folder has no identity yet.
export function peekDevice(dataDir){return fs.existsSync(path.join(dataDir,'device.json'))?readDevice(dataDir):null;}
export function patchDevice(dataDir,body){
 if(!body || Object.keys(body).length!==1 || !Object.hasOwn(body,'label') || typeof body.label!=='string' || body.label.trim().length>120)fail('Only a device label of at most 120 characters may be changed.',400);
 const d={...readDevice(dataDir),label:body.label.trim()};writeClassroomJson(path.join(dataDir,'device.json'),d);return d;
}

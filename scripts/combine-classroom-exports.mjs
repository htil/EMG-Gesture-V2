#!/usr/bin/env node
// Offline, read-only inputs. Node >=22; no dependencies or network.
import { open, mkdir, writeFile, copyFile, rm } from 'node:fs/promises';
import { createReadStream, constants } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Writable } from 'node:stream';
const fail = message => {throw new Error(message);};
const canonical = value => Array.isArray(value) ? '['+value.map(canonical).join(',')+']' : value && typeof value==='object' ? '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}' : JSON.stringify(value);
async function hash(file) {const h=createHash('sha256'); await pipeline(createReadStream(file),new Writable({write(b,e,cb){h.update(b);cb();}}));return h.digest('hex');}
async function range(f,offset,size) {const b=Buffer.alloc(size);const {bytesRead}=await f.read(b,0,size,offset);if(bytesRead!==size)fail('Truncated ZIP');return b;}

function parseCsv(text){const rows=[];let row=[],cell='',q=false;for(let i=0;i<text.length;i++){const ch=text[i];
 if(q){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else q=false;}else cell+=ch;}
 else if(ch==='"')q=true;else if(ch===','){row.push(cell);cell='';}else if(ch==='\r'){}else if(ch==='\n'){row.push(cell);rows.push(row);row=[];cell='';}else cell+=ch;}
 if(cell!==''||row.length){row.push(cell);rows.push(row);}return rows.filter(r=>r.length>1||r[0]!=='');}
const column=(text,name)=>{const rows=parseCsv(text);if(!rows.length)return [];const i=rows[0].indexOf(name);if(i<0)fail(`CSV is missing column ${name}.`);return rows.slice(1).map(r=>r[i]);};
async function inspect(file) {
 const f=await open(file,'r');try {
 const size=(await f.stat()).size, tail=await range(f,Math.max(0,size-65557),Math.min(size,65557));
 let e=tail.length-22;while(e>=0 && tail.readUInt32LE(e)!==0x06054b50)e--;if(e<0)fail('Missing ZIP central directory');
 const count=tail.readUInt16LE(e+10), length=tail.readUInt32LE(e+12), start=tail.readUInt32LE(e+16);
 const directory=await range(f,start,length), entries=[];let pos=0;
 for(let i=0;i<count;i++) {if(directory.readUInt32LE(pos)!==0x02014b50)fail('Invalid ZIP central directory');const n=directory.readUInt16LE(pos+28), x=directory.readUInt16LE(pos+30), c=directory.readUInt16LE(pos+32);const name=directory.subarray(pos+46,pos+46+n).toString('utf8');const local=directory.readUInt32LE(pos+42), bytes=directory.readUInt32LE(pos+24), method=directory.readUInt16LE(pos+10);const header=await range(f,local,30);entries.push({name,bytes,method,offset:local+30+header.readUInt16LE(26)+header.readUInt16LE(28)});pos+=46+n+x+c;}
 const entry=entries.find(e=>e.name==='classroom-export-manifest.json');if(!entry)fail('Missing classroom-export-manifest.json: legacy export cannot be assigned a classroom; export with the classroom protocol backend.');
 if(entry.method!==0)fail('Unsupported compressed manifest entry; the classroom export writer stores entries uncompressed.');
 const manifest=JSON.parse((await range(f,entry.offset,entry.bytes)).toString('utf8'));
 if(manifest.schemaVersion!==1)fail(`Unsupported classroom-export-manifest schemaVersion ${JSON.stringify(manifest.schemaVersion)} in ${file} (supported: 1).`);
 for(const key of ['exportId'])if(typeof manifest[key]!=='string'||!manifest[key])fail(`Invalid manifest: ${key} missing in ${file}.`);
 if(!manifest.device||typeof manifest.device.deviceId!=='string'||!manifest.device.deviceId)fail(`Invalid manifest: device.deviceId missing in ${file}.`);
 for(const key of ['classrooms','participants','files'])if(!Array.isArray(manifest[key]))fail(`Invalid manifest: ${key} must be an array in ${file}.`);
 let lineage=null;const le=entries.find(e=>e.name==='classroom-lineage.json');
 if(!le){if(manifest.participants.length>0)fail(`Missing classroom-lineage.json in ${file}: it lists ${manifest.participants.length} participant(s), so trial rows cannot be flattened. Re-export with the current backend.`);}
 else{
  if(le.method!==0)fail('Unsupported compressed classroom-lineage.json entry.');
  const bytes=await range(f,le.offset,le.bytes),listed=manifest.files.find(x=>x.name==='classroom-lineage.json');
  if(!listed)fail(`classroom-lineage.json in ${file} is not covered by the manifest file list; refusing an unverifiable lineage.`);
  const actual=createHash('sha256').update(bytes).digest('hex');
  if(actual!==listed.sha256||bytes.length!==listed.bytes)fail(`classroom-lineage.json SHA-256/size does not match its manifest in ${file} (corrupt or altered export).`);
  lineage=JSON.parse(bytes.toString('utf8'));
  if(lineage.schemaVersion!==1)fail(`Unsupported classroom-lineage schemaVersion ${JSON.stringify(lineage.schemaVersion)} in ${file} (supported: 1).`);
 // Every other member the manifest lists must be present and intact; the flat game tables must agree with the lineage (no silently missing runs/attempts).
 const members=new Map();
 for(const listed of manifest.files){const ent=entries.find(x=>x.name===listed.name);
  if(!ent)fail(`Manifest lists ${listed.name} but it is missing from ${file}.`);
  if(ent.method!==0)fail(`Unsupported compressed entry ${listed.name} in ${file}.`);
  const data=listed.name==='classroom-lineage.json'?bytes:await range(f,ent.offset,ent.bytes);
  if(createHash('sha256').update(data).digest('hex')!==listed.sha256||data.length!==listed.bytes)fail(`SHA-256/size mismatch for ${listed.name} in ${file} (corrupt or altered export).`);
  members.set(listed.name,data);}
 if(members.has('attempts.csv')||members.has('runs.csv')){
  const measured=(lineage.runs??[]);
  if(members.has('runs.csv')){const a=new Set(column(members.get('runs.csv').toString('utf8'),'run_id')),b=new Set(measured.map(r=>r.runId??r.id));
   const onlyCsv=[...a].filter(x=>!b.has(x)),onlyLineage=[...b].filter(x=>!a.has(x));
   if(onlyCsv.length||onlyLineage.length)fail(`runs.csv and classroom-lineage.json disagree in ${file}: only in runs.csv ${JSON.stringify(onlyCsv)}; only in lineage ${JSON.stringify(onlyLineage)}. A run saved outside the collection path cannot be flattened safely.`);}
  if(members.has('attempts.csv')){const a=new Set(column(members.get('attempts.csv').toString('utf8'),'attempt_id')),b=new Set(measured.flatMap(r=>(r.outcomes??[]).map(o=>o.attemptId)));
   const onlyCsv=[...a].filter(x=>!b.has(x)),onlyLineage=[...b].filter(x=>!a.has(x));
   if(onlyCsv.length||onlyLineage.length)fail(`attempts.csv and classroom-lineage.json disagree in ${file}: only in attempts.csv ${JSON.stringify(onlyCsv.slice(0,5))} (${onlyCsv.length}); only in lineage ${JSON.stringify(onlyLineage.slice(0,5))} (${onlyLineage.length}). Refusing rather than dropping trials.`);}}
 }
 return {manifest,entries,lineage};
 } finally {await f.close();}
}
const identity = values => JSON.stringify(values);
const csv = rows => {const keys=[...new Set(rows.flatMap(Object.keys))];return keys.map(k=>JSON.stringify(k)).join(',')+'\r\n'+rows.map(r=>keys.map(k=>JSON.stringify(typeof r[k]==='object'?JSON.stringify(r[k]):String(r[k]??''))).join(',')).join('\r\n')+'\r\n';};

const RESULTS=new Set(['correct','wrong','unknown','recording_failure']);
const eq=(a,b)=>canonical(a)===canonical(b);
// Validate one game record (measured run or practice game) against its own export and flatten every outcome. Any inconsistency refuses the whole combine.
function flattenGame(rec,kind,manifest,file,provenance){
 const where=`${kind} record ${JSON.stringify(rec.id??rec.runId)} in ${file}`;
 const purpose=kind==='practice'?'practice':'measured';
 if(rec.purpose!==purpose)fail(`Invalid purpose ${JSON.stringify(rec.purpose)} (expected ${purpose}) for ${where}.`);
 const person=manifest.participants.find(p=>p.participantId===rec.participantId);
 if(!person)fail(`Participant ${JSON.stringify(rec.participantId)} of ${where} is not in the export manifest.`);
 const c=rec.classroom??{},dev=manifest.device.deviceId;
 if(c.deviceId!==dev||person.deviceId!==dev)fail(`Device mismatch for ${where}: record ${JSON.stringify(c.deviceId)}, participant ${JSON.stringify(person.deviceId)}, exporting device ${JSON.stringify(dev)}.`);
 for(const f of ['classroomId','classroomSessionId','assignedCondition','setupFingerprint'])if(c[f]!==person[f])fail(`Classroom ${f} of ${where} (${JSON.stringify(c[f])}) differs from its participant (${JSON.stringify(person[f])}).`);
 if(rec.condition!==c.assignedCondition)fail(`Condition ${JSON.stringify(rec.condition)} of ${where} differs from the classroom assignment ${JSON.stringify(c.assignedCondition)}.`);
 const round=(person.rounds??[]).find(r=>r.sessionId===rec.sessionId&&r.round===rec.round&&r.generation===rec.generation);
 if(!round)fail(`Session/round ${JSON.stringify([rec.sessionId,rec.round,rec.generation])} of ${where} matches no round in the manifest.`);
 const runId=rec.runId??rec.id;if(!runId||(rec.id!==undefined&&rec.runId!==undefined&&rec.id!==rec.runId))fail(`Run identity inconsistent for ${where}.`);
 const owner=rec.runOwner;if(owner)for(const [a,b] of [['participantId',rec.participantId],['sessionId',rec.sessionId],['round',rec.round],['generation',rec.generation]])if(owner[a]!==b)fail(`runOwner.${a} of ${where} differs from the record.`);
 if(!['complete','incomplete'].includes(rec.completionStatus))fail(`completionStatus ${JSON.stringify(rec.completionStatus)} unsupported for ${where}.`);
 if(!Array.isArray(rec.outcomes)||!Number.isInteger(rec.expectedTrialCount)||rec.expectedTrialCount<1)fail(`Missing outcomes/expectedTrialCount for ${where}.`);
 if(rec.completionStatus==='complete'?rec.outcomes.length!==rec.expectedTrialCount:rec.outcomes.length>rec.expectedTrialCount)fail(`outcomes (${rec.outcomes.length}) vs expectedTrialCount (${rec.expectedTrialCount}) invalid for ${rec.completionStatus} ${where}.`);
 const sequence=kind==='practice'?rec.trialSequence:rec.officialSequence;
 return rec.outcomes.map((o,i)=>{
  if(o?.trialIndex!==i+1)fail(`trialIndex ${JSON.stringify(o?.trialIndex)} at position ${i+1} (must be contiguous from 1) in ${where}.`);
  if(o.attemptId!==`${runId}:${i+1}`)fail(`attemptId ${JSON.stringify(o.attemptId)} must be ${runId}:${i+1} in ${where}.`);
  if(!RESULTS.has(o.result))fail(`Unsupported result ${JSON.stringify(o.result)} (trial ${i+1}) in ${where}.`);
  if(typeof o.expectedGestureId!=='string'||!o.expectedGestureId||(Array.isArray(sequence)&&sequence[i]!==undefined&&sequence[i]!==o.expectedGestureId))fail(`expectedGestureId ${JSON.stringify(o.expectedGestureId)} invalid or off-sequence (trial ${i+1}) in ${where}.`);
  const pred=o.predictedGestureId??null;
  if(o.result==='correct'&&pred!==o.expectedGestureId)fail(`'correct' trial ${i+1} has prediction ${JSON.stringify(pred)} != expected in ${where}.`);
  if(o.result==='wrong'&&(pred===null||pred===o.expectedGestureId))fail(`'wrong' trial ${i+1} needs a different non-null prediction in ${where}.`);
  if((o.result==='unknown'&&pred!==null&&pred!=='unknown')||(o.result==='recording_failure'&&pred!==null))fail(`${o.result} trial ${i+1} must not carry a prediction in ${where}.`);
  return {identity:identity([dev,rec.participantId,purpose,runId,i+1]),deviceId:dev,deviceLabel:manifest.device.label??null,
   classroomId:c.classroomId,classroomSessionId:c.classroomSessionId,assignedCondition:c.assignedCondition,setupFingerprint:c.setupFingerprint,configurationDigest:c.configurationDigest??null,
   experimentId:rec.experimentId??null,participantId:rec.participantId,isTestParticipant:rec.isTestParticipant??null,condition:rec.condition,
   purpose,runKind:rec.runKind??null,runId,runCompletionStatus:rec.completionStatus,expectedTrialCount:rec.expectedTrialCount,sessionId:rec.sessionId,generation:rec.generation,round:rec.round,
   modelRevisionId:rec.modelRevisionId??null,signalSource:rec.signalSource??null,evidenceKind:rec.evidenceKind??null,runStartedAt:rec.startedAt??null,runEndedAt:rec.endedAt??null,
   trialIndex:o.trialIndex,attemptId:o.attemptId,expectedGestureId:o.expectedGestureId,expectedGestureName:o.expectedGestureName??null,predictedGestureId:pred,predictedGestureName:o.predictedGestureName??null,
   result:o.result,correct:o.result==='correct',cueAt:o.cueAt??null,recordingStartedAt:o.recordingStartedAt??null,recordingEndedAt:o.recordingEndedAt??null,inferenceStartedAt:o.inferenceStartedAt??null,inferenceEndedAt:o.inferenceEndedAt??null,sampleCount:o.sampleCount??null,
   provenance:[provenance],rawOutcome:o};
 });
}
// Identical rows from re-exports merge (provenance accumulates); a trial identity whose content differs is a real conflict.
function addTrial(map,row){const prior=map.get(row.identity);
 if(!prior){map.set(row.identity,row);return;}
 const strip=({provenance,...rest})=>rest;
 if(!eq(strip(prior),strip(row)))fail(`Conflicting trial ${row.identity}: exports ${prior.provenance.map(x=>x.exportId).join(',')} and ${row.exportId} disagree on its content. Trial records are immutable; do not combine until resolved.`);
 prior.provenance.push(...row.provenance);}
async function combine(out,inputs) {
 // 1. Load and fully validate every input BEFORE creating any output.
 const exports=[];
 for(const file of inputs){const {manifest:m,lineage}=await inspect(file);const sha256=await hash(file);
  exports.push({deviceId:m.device.deviceId,exportId:m.exportId,sha256,snapshot:path.posix.join('originals',m.device.deviceId,m.exportId+'.zip'),sourceFiles:[path.resolve(file)],manifest:m,lineage,input:file});}
 // Deterministic order: results must not depend on the order files were named on the command line.
 exports.sort((x,y)=>identity([x.deviceId,x.exportId])<identity([y.deviceId,y.exportId])?-1:1);
 // Independent Surfaces cannot synchronize, so disagreement is only detectable here.
 const seenExports=new Map(),classes=new Map();
 for(const e of exports){
  if(seenExports.has(e.exportId))fail(`Duplicate exportId ${e.exportId}: the same export was supplied twice (${seenExports.get(e.exportId)} and ${e.sourceFiles[0]}).`);
  seenExports.set(e.exportId,e.sourceFiles[0]);
  for(const c of e.manifest.classrooms){
   const key=identity([c.classroomId,c.classroomSessionId]),prior=classes.get(key);
   if(!prior){classes.set(key,{c,file:e.sourceFiles[0]});continue;}
   for(const field of ['assignedCondition','setupFingerprint'])if(prior.c[field]!==c[field])fail(`Conflicting ${field} for classroom ${c.classroomId} / meeting ${c.classroomSessionId}: ${JSON.stringify(prior.c[field])} in ${prior.file} vs ${JSON.stringify(c[field])} in ${e.sourceFiles[0]}. Surfaces in one classroom must share one setup; do not combine until resolved.`);
  }
 }
 // 2. Flatten. Participants/rounds keep every distinct version (a later re-export may legitimately show more progress);
 //    trial rows are immutable evidence, so identical copies merge and any difference is a conflict.
 const participants=new Map(),rounds=new Map(),trialMap=new Map();
 const keep=(map,row)=>{const strip=({provenance,...r})=>r,k=row.identity+'|'+canonical(strip(row)),prior=map.get(k);if(prior)prior.provenance.push(...row.provenance);else map.set(k,row);};
 for(const e of exports){const m=e.manifest,file=e.sourceFiles[0];
  const prov=entry=>({exportId:e.exportId,snapshot:e.snapshot,entry});
  for(const person of m.participants){const {rounds:rs,...metadata}=person;
   if(person.deviceId!==m.device.deviceId)fail(`Participant ${person.participantId} in ${file} claims device ${person.deviceId}, but the export is from ${m.device.deviceId}.`);
   const base={...metadata,identity:identity([person.deviceId,person.participantId]),provenance:[prov('classroom-export-manifest.json')]};
   keep(participants,structuredClone(base));
   for(const r of rs??[])keep(rounds,{...structuredClone(base),...structuredClone(r),identity:identity([person.deviceId,person.participantId,r.sessionId,r.generation,r.round]),provenance:[prov('classroom-export-manifest.json')]});}
  if(e.lineage){
   for(const run of e.lineage.runs??[])for(const row of flattenGame(run,'measured',m,file,prov('classroom-lineage.json')))addTrial(trialMap,row);
   for(const rec of (e.lineage.practice??[]).filter(x=>x.kind==='game'))for(const row of flattenGame(rec,'practice',m,file,prov('classroom-lineage.json')))addTrial(trialMap,row);
  }
 }
 const order=map=>[...map.values()].map(r=>({...r,provenance:r.provenance.sort((x,y)=>identity([x.exportId,x.entry])<identity([y.exportId,y.entry])?-1:1)})).sort((x,y)=>x.identity<y.identity?-1:x.identity>y.identity?1:0);
 const P=order(participants),R=order(rounds),T=order(trialMap);
 // 3. Write (all-or-nothing).
 await mkdir(out);try {
  for(const e of exports){const target=path.join(out,e.snapshot);await mkdir(path.dirname(target),{recursive:true});await copyFile(e.input,target,constants.COPYFILE_EXCL);}
  const csvTrials=T.map(({rawOutcome,...rest})=>rest); // raw source outcome stays in trials.json and in the preserved original ZIP
  for(const [name,rows,flat] of [['participants',P,P],['rounds',R,R],['trials',T,csvTrials]]){await writeFile(path.join(out,name+'.json'),JSON.stringify(rows,null,2),{flag:'wx'});await writeFile(path.join(out,name+'.csv'),csv(flat),{flag:'wx'});}
  const slim=exports.map(({manifest,lineage,input,...rest})=>({...rest,manifest}));
  await writeFile(path.join(out,'combined-manifest.json'),JSON.stringify({schemaVersion:2,trialSchema:1,exports:slim,counts:{participants:P.length,rounds:R.length,trials:T.length,measuredTrials:T.filter(t=>t.purpose==='measured').length,practiceTrials:T.filter(t=>t.purpose==='practice').length}},null,2),{flag:'wx'});
 }catch(error){await rm(out,{recursive:true,force:true});throw error;}
}
async function main(){const args=process.argv.slice(2);const i=args.indexOf('--out');if(i<0||!args[i+1])fail('Usage: node scripts/combine-classroom-exports.mjs --out NEW_DIRECTORY INPUT.zip [INPUT.zip ...]');const out=path.resolve(args.splice(i,2)[1]);if(!args.length)fail('At least one input ZIP required');await combine(out,args.map(p=>path.resolve(p)));console.log('Combined exports written to '+out);}
main().catch(error=>{console.error('Combine refused: '+error.message);process.exitCode=1;});

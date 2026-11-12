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
async function inspect(file) {
 const f=await open(file,'r');try {
 const size=(await f.stat()).size, tail=await range(f,Math.max(0,size-65557),Math.min(size,65557));
 let e=tail.length-22;while(e>=0 && tail.readUInt32LE(e)!==0x06054b50)e--;if(e<0)fail('Missing ZIP central directory');
 const count=tail.readUInt16LE(e+10), length=tail.readUInt32LE(e+12), start=tail.readUInt32LE(e+16);
 const directory=await range(f,start,length), entries=[];let pos=0;
 for(let i=0;i<count;i++) {if(directory.readUInt32LE(pos)!==0x02014b50)fail('Invalid ZIP central directory');const n=directory.readUInt16LE(pos+28), x=directory.readUInt16LE(pos+30), c=directory.readUInt16LE(pos+32);const name=directory.subarray(pos+46,pos+46+n).toString('utf8');const local=directory.readUInt32LE(pos+42), bytes=directory.readUInt32LE(pos+24);const header=await range(f,local,30);entries.push({name,bytes,offset:local+30+header.readUInt16LE(26)+header.readUInt16LE(28)});pos+=46+n+x+c;}
 const entry=entries.find(e=>e.name==='classroom-export-manifest.json');if(!entry)fail('Missing classroom-export-manifest.json: legacy export cannot be assigned a classroom; export with the classroom protocol backend.');
 const manifest=JSON.parse((await range(f,entry.offset,entry.bytes)).toString('utf8'));return {manifest,entries};
 } finally {await f.close();}
}
const identity = values => JSON.stringify(values);
const csv = rows => {const keys=[...new Set(rows.flatMap(Object.keys))];return keys.map(k=>JSON.stringify(k)).join(',')+'\r\n'+rows.map(r=>keys.map(k=>JSON.stringify(typeof r[k]==='object'?JSON.stringify(r[k]):String(r[k]??''))).join(',')).join('\r\n')+'\r\n';};
async function combine(out,inputs) {
 const exports=[],participants=[],rounds=[],trials=[];
 for(const file of inputs) {
 const {manifest:m,entries}=await inspect(file);const sha256=await hash(file);const snapshot=path.posix.join('originals',m.device.deviceId,m.exportId+'.zip');
 exports.push({deviceId:m.device.deviceId,exportId:m.exportId,sha256,snapshot,sourceFiles:[path.resolve(file)],manifest:m,entries});
 for(const p of m.participants) {const {rounds:rs,...metadata}=p;const base={...metadata,identity:identity([p.deviceId,p.participantId]),provenance:[{exportId:m.exportId,sourceFile:path.resolve(file),entry:'classroom-export-manifest.json'}]};participants.push(base);for(const r of rs??[])rounds.push({...base,...r,identity:identity([p.deviceId,p.participantId,r.sessionId,r.generation,r.round])});}
 }
 // Independent Surfaces cannot synchronize, so disagreement is only detectable here. Refuse before writing anything.
 const seenExports=new Map(),classes=new Map();
 for(const e of exports){
  if(seenExports.has(e.manifest.exportId))fail(`Duplicate exportId ${e.manifest.exportId}: the same export was supplied twice (${seenExports.get(e.manifest.exportId)} and ${e.sourceFiles[0]}).`);
  seenExports.set(e.manifest.exportId,e.sourceFiles[0]);
  for(const c of e.manifest.classrooms??[]){
   const key=identity([c.classroomId,c.classroomSessionId]),prior=classes.get(key);
   if(!prior){classes.set(key,{c,file:e.sourceFiles[0]});continue;}
   for(const field of ['assignedCondition','setupFingerprint'])if(prior.c[field]!==c[field])fail(`Conflicting ${field} for classroom ${c.classroomId} / meeting ${c.classroomSessionId}: ${JSON.stringify(prior.c[field])} in ${prior.file} vs ${JSON.stringify(c[field])} in ${e.sourceFiles[0]}. Surfaces in one classroom must share one setup; do not combine until resolved.`);
  }
 }
 await mkdir(out);try {for(let i=0;i<exports.length;i++){const target=path.join(out,exports[i].snapshot);await mkdir(path.dirname(target),{recursive:true});await copyFile(inputs[i],target,constants.COPYFILE_EXCL);}
 for(const [name,rows] of Object.entries({participants,rounds,trials})){await writeFile(path.join(out,name+'.json'),JSON.stringify(rows,null,2),{flag:'wx'});await writeFile(path.join(out,name+'.csv'),csv(rows),{flag:'wx'});}
 await writeFile(path.join(out,'combined-manifest.json'),JSON.stringify({schemaVersion:1,exports,counts:{participants:participants.length,rounds:rounds.length,trials:trials.length}},null,2),{flag:'wx'});
 }catch(error){await rm(out,{recursive:true,force:true});throw error;}
}
async function main(){const args=process.argv.slice(2);const i=args.indexOf('--out');if(i<0||!args[i+1])fail('Usage: node scripts/combine-classroom-exports.mjs --out NEW_DIRECTORY INPUT.zip [INPUT.zip ...]');const out=path.resolve(args.splice(i,2)[1]);if(!args.length)fail('At least one input ZIP required');await combine(out,args.map(p=>path.resolve(p)));console.log('Combined exports written to '+out);}
main().catch(error=>{console.error('Combine refused: '+error.message);process.exitCode=1;});

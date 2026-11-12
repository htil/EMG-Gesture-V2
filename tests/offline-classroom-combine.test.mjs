// SYNTHETIC fixtures only: no participant records or API receipts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { zipStore } from '../server/zip-store.mjs';
const cli = new URL('../scripts/combine-classroom-exports.mjs', import.meta.url);
const digest = b => createHash('sha256').update(b).digest('hex');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function fixture(device = 'SYNTHETIC-device-A', n = 1) {
 const classroom = {classroomId:'SYNTHETIC-class',classroomSessionId:'SYNTHETIC-meeting',assignedCondition:'button',configurationId:`config-${device}`,configurationDigest:`local-${device}`,setupFingerprint:'synthetic-common',counts:{practiceExamplesPerGesture:2,practiceGameTrials:6,measuredExamplesPerGesture:6,measuredGameTrials:10},captureDurationMs:2000,introductionUrl:null};
 return {schemaVersion:1,exportId:uuid(n),exportedAt:'2026-11-11T00:00:00Z',device:{deviceId:device,label:'SYNTHETIC'},classrooms:[classroom],participants:[{...classroom,participantId:'SYNTHETIC-P-same',deviceId:device,rounds:[{round:1,generation:1,sessionId:'SYNTHETIC-dataset',classroom,practice:{status:'skipped',reason:'synthetic fixture'}}]}]};
}
const run = (out, files, extra=[]) => spawnSync(process.execPath,[cli.pathname,'--out',out,...extra,...files],{encoding:'utf8'});
async function sandbox() {return mkdtemp(path.join(tmpdir(),'SYNTHETIC combine spaces '));}
async function archive(root,name,manifest,extra=[], transform = x=>x) {
 const b=transform(zipStore([{name:'classroom-export-manifest.json',data:JSON.stringify(manifest)},...extra]));
 const file=path.join(root,name); await writeFile(file,b); return {file,b};
}
const json = async file => JSON.parse(await readFile(file,'utf8'));

test('two SYNTHETIC devices retain compound identities and exact ZIP snapshots in space paths',async()=>{
 const root=await sandbox(), a=await archive(root,'device a.zip',fixture()), b=await archive(root,'device b.zip',fixture('SYNTHETIC-device-B',2));
 const out=path.join(root,'new output'); const result=run(out,[a.file,b.file]); assert.equal(result.status,0,result.stderr);
 const m=await json(path.join(out,'combined-manifest.json')); assert.equal(m.exports.length,2);
 for (const [i,source] of [a,b].entries()) {assert.deepEqual(await readFile(path.join(out,m.exports[i].snapshot)),source.b);assert.equal(m.exports[i].sha256,digest(source.b));assert.equal(digest(await readFile(source.file)),digest(source.b));}
 const p=await json(path.join(out,'participants.json'));assert.equal(p.length,2);assert.notEqual(p[0].identity,p[1].identity);
 assert.equal((await json(path.join(out,'rounds.json'))).length,2);
 assert.match(await readFile(path.join(out,'participants.csv'),'utf8'),/SYNTHETIC-device-A/);
});

import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
import {balancedClassroomSequence} from '../server/classroom-protocol.mjs';
test('balanced classroom sequence supports 2,6,10,200 with bounded execution and max3 streak',()=>{
 const url=new URL('../server/classroom-protocol.mjs',import.meta.url).href;
 const child=spawnSync(process.execPath,['--input-type=module','-e',`import {balancedClassroomSequence as seq} from ${JSON.stringify(url)}; console.log(JSON.stringify([2,6,10,200].map(n=>seq(n))));`],{timeout:1500,encoding:'utf8'});
 assert.equal(child.error,undefined,String(child.error));assert.equal(child.status,0,child.stderr);
 const seqs=JSON.parse(child.stdout);for(const [i,count] of [2,6,10,200].entries()){const s=seqs[i];assert.equal(s.length,count);assert.equal(s.filter(g=>g==='wrist-up').length,count/2);let streak=1,max=1;for(let k=1;k<s.length;k++){streak=s[k]===s[k-1]?streak+1:1;max=Math.max(max,streak);}assert.ok(max<=3);if(count>2)assert.ok(max>1);}
 for(const n of [0,1,3,201,NaN,'6'])assert.throws(()=>balancedClassroomSequence(n));
});

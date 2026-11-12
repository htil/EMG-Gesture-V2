import test from 'node:test';
import assert from 'node:assert/strict';
import * as protocol from '../src/app/study/evaluationProtocol.mjs';
test('configurable balanced generator terminates for count2 and preserves exact balance through200',()=>{
 assert.equal(typeof protocol.createBalancedSequence,'function');
 for(const count of [2,4,6,10,20,198,200]) for(let seed=0;seed<20;seed++){
  const sequence=protocol.createBalancedSequence(seed,count);
  assert.equal(protocol.validateBalancedSequence(sequence,count),true);
  assert.equal(sequence.length,count);assert.equal(sequence.filter(x=>x==='wrist-up').length,count/2);
  assert.deepEqual(sequence,protocol.createBalancedSequence(seed,count));
 }
 for(const count of [undefined,0,1,3,201,202,2.5,'6',NaN]){
  assert.equal(protocol.validateBalancedSequence(['wrist-up','wrist-down'],count),false);
  assert.throws(()=>protocol.createBalancedSequence('seed',count));
 }
 assert.equal(protocol.validateBalancedSequence(['wrist-up','wrist-down'],2),true);
 assert.equal(protocol.validateBalancedSequence(['wrist-up','wrist-down','wrist-up','wrist-down'],4),false);
 assert.equal(protocol.validateBalancedSequence(['wrist-up','bad'],2),false);
 assert.equal(protocol.validateOfficialSequence(['wrist-up','wrist-down']),false);
 assert.equal(protocol.generateOfficialSequence('old').length,20);
});

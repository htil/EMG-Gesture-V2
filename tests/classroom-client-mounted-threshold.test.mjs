// Isolated file: a second practice-capture flow in the same Node process hangs the fixture (cause under investigation; passes alone).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,text} from './support/classroom-client-mounted-fixture.mjs';
for(const condition of ['threshold']) test(`${condition}: joined classroom preparation saves flow5 rest then exact two isolated examples per gesture`,async t=>{
 const h=await mount(t,condition);
 await h.click('Begin practice');await h.click('Start mock stream');await h.advance(500);await h.click('I’m ready to rest');await h.click('Begin resting recording');await h.advance(10500);
 const rest=(await h.read()).find(r=>r.kind==='rest');assert.equal(rest.flowVersion,5);assert.equal(rest.attemptId,(await h.call('POST','/join',{id:h.p.id})).body.protocolState.practice.attemptId);
 await h.click('Begin gesture practice');
 const select=id=>h.settle(()=>h.renderer.root.findAllByType('darkselect-fixture').find(n=>n.props.label==='Gesture').props.onChange(id));
 for(const id of ['wrist-up','wrist-down']){await select(id);for(let i=0;i<2;i++){if(condition==='button')await h.click('Capture Space');await h.advance(6500);if(h.button('Continue practice'))await h.click('Continue practice');}}
 await h.advance(3000);await h.whenPracticeSaved();const records=await h.read();assert.equal(records.filter(r=>r.kind==='capture').length,4,JSON.stringify(records.map(r=>r.kind)));
 const measured=JSON.parse(localStorage.getItem('emg-study-session'));assert.deepEqual(measured.trials,[]);assert.equal(measured.capturesMax,6);assert.equal(measured.obstacleCount,10);
 await h.click('Review captures');assert.ok(h.button('Train model'));assert.ok(!text(h.renderer.toJSON()).includes('Practise replacing an example'));
 await h.click('Train model');await h.advance(1500);await h.whenPracticeSaved();
 assert.equal((await h.read()).filter(r=>r.kind==='training'&&r.status==='success').length,1);
 await h.click('Play');await h.click('Start practice game');const game=h.renderer.root.findByType('gamescreen-fixture').props;
 assert.equal(game.protocolVersion,'classroom-between-subject-v1');assert.equal(game.expectedTrialCount,6);assert.equal(game.trialSequence.length,6);assert.equal(game.runOwner.practiceAttemptId,rest.attemptId);
 const runId='synthetic-practice-run',startedAt=Date.now(),names={'wrist-up':'Wrist up','wrist-down':'Wrist down'};
 await h.emitGame({protocolVersion:game.protocolVersion,expectedTrialCount:6,trialSequence:game.trialSequence,runOwner:game.runOwner,condition,runKind:'practice',runId,startedAt,endedAt:startedAt+18000,completionStatus:'complete',gameScore:0,difficulty:'standard',obstacleSuccess:false,outcomes:game.trialSequence.map((g,i)=>({trialIndex:i+1,attemptId:`${runId}:${i+1}`,expectedGestureId:g,expectedGestureName:names[g],result:'unknown',predictedGestureId:null,predictedGestureName:null,cueAt:startedAt+i*2500,recordingStartedAt:startedAt+i*2500,recordingEndedAt:startedAt+i*2500+2000,inferenceStartedAt:startedAt+i*2500+2000,inferenceEndedAt:startedAt+i*2500+2001,sampleCount:40}))});
 await h.whenPracticeSaved();assert.equal((await h.read()).filter(r=>r.kind==='game').length,1);
 await h.click('Begin collection');await h.advance(100);await h.whenPracticeSaved();const read=(await h.call('POST','/join',{id:h.p.id})).body;
 assert.equal(read.protocolState.practice.status,'completed',JSON.stringify({ui:text(h.renderer.toJSON()),records:(await h.read()).map(r=>({kind:r.kind,id:r.id})),posts:h.writes.map(w=>({url:w.url,kind:w.body.record?.kind}))}));assert.deepEqual(read.restored.trials,[]);assert.equal(read.restored.modelRevisionId,null);
 assert.deepEqual(JSON.parse(localStorage.getItem('emg-study-session')).trials,[]);assert.ok(!text(h.renderer.toJSON()).includes('Practice objective'));
});

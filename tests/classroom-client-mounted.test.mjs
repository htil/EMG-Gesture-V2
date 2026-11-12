import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,text} from './support/classroom-client-mounted-fixture.mjs';
test('entry default follows stored policy; researcher skip is scoped to joined server session, never skips calibration',async t=>{
 const h=await mount(t,'button',{gate:true});
 const root=h.renderer.root;await h.settle(()=>root.findByProps({id:'participant-id'}).props.onChange({target:{value:h.p.id}}));
 const choice=root.findByProps({'aria-label':'Gesture practice choice'});assert.equal(choice.props.value,'configured');
 await h.settle(()=>choice.props.onChange({target:{value:'skip'}}));
 await h.settle(()=>root.findByProps({'aria-label':'Researcher PIN'}).props.onChange({target:{value:h.pin}}));
 await h.settle(()=>root.findByProps({'aria-label':'Practice decision reason'}).props.onChange({target:{value:'Synthetic researcher exception'}}));
 await h.settle(()=>root.findByType('form').props.onSubmit({preventDefault(){}}));await h.advance(100);
 const joined=(await h.call('POST','/join',{id:h.p.id})).body;assert.equal(joined.protocolState.practice.status,'skipped');
 const decision=h.writes.find(w=>w.url.endsWith('/protocol/practice/decision'));assert.equal(decision.body.sessionId,joined.sessionId);
 assert.equal(localStorage.getItem('emg-admin-pin'),null);assert.ok(!localStorage.getItem('emg-study-session').includes(h.pin));
 await h.reload();assert.ok(h.button('Redo resting setup'));assert.equal(h.button('Begin practice'),undefined);
 assert.deepEqual(JSON.parse(localStorage.getItem('emg-study-session')).trials,[]);
});
test('active flow5 reload restores rehearsal checkpoint and saved capture, but requires fresh rest before further recording',async t=>{
 const h=await mount(t,'button');await h.click('Begin practice');await h.click('Start mock stream');await h.advance(100);await h.click('I’m ready to rest');await h.click('Begin resting recording');await h.advance(10500);await h.click('Begin gesture practice');await h.click('Capture Space');await h.advance(5500);await h.whenPracticeSaved();
 const first=(await h.read()).find(r=>r.kind==='capture');assert.ok(first);
 const j=JSON.parse(localStorage.getItem('emg-practice-durable-v5'));assert.equal(Object.values(j.checkpoints)[0]?.session.trials[0]?.id,first.id);
 await h.reload();assert.equal(h.button('Begin practice'),undefined);assert.ok(h.button('Redo resting setup'));await h.click('Start mock stream');await h.advance(6000);
 assert.equal((await h.read()).filter(r=>r.kind==='capture').length,1);assert.equal(h.button('Capture Space').props.disabled,true);
 await h.click('Redo resting setup');await h.click('Begin resting recording');await h.advance(10500);await h.click('Capture Space');await h.advance(5500);await h.whenPracticeSaved();
 const records=await h.read(),captures=records.filter(r=>r.kind==='capture');assert.equal(captures.length,2);assert.equal(new Set(captures.map(r=>r.attemptId)).size,1);assert.notEqual(captures[0].calibration.restId,captures[1].calibration.restId);assert.notEqual(captures[0].restId,captures[1].restId);
 assert.deepEqual(JSON.parse(localStorage.getItem('emg-study-session')).trials,[]);
});
for(const condition of ['button','threshold']) test(`${condition}: authorized practice skip still requires fresh rest, twelve measured examples, distinct official model and ten indexed trials`,async t=>{
 const h=await mount(t,condition);const joined=(await h.call('POST','/join',{id:h.p.id})).body;
 const scope={id:h.p.id,sessionId:joined.sessionId,generation:joined.generation,round:joined.round,condition};
 const decision=await h.call('POST','/protocol/practice/decision',{...scope,action:'skip',reason:'Synthetic measured-path acceptance'},true);assert.equal(decision.status,200,JSON.stringify(decision));await h.reload();
 assert.equal(h.button('Begin practice'),undefined);await h.click('Start mock stream');await h.advance(500);assert.equal(h.button('Capture Space')?.props.disabled??true,true);
 await h.click('Redo resting setup');await h.click('Begin resting recording');await h.advance(10500);
 for(const id of ['wrist-up','wrist-down']){await h.settle(()=>h.renderer.root.findAllByType('darkselect-fixture').find(n=>n.props.label==='Gesture').props.onChange(id));for(let i=0;i<6;i++){if(condition==='button')await h.click('Capture Space');await h.advance(6500);}}
 await h.advance(3000);await h.whenSaved();let s=JSON.parse(localStorage.getItem('emg-study-session'));assert.equal(s.trials.length,12,text(h.renderer.toJSON()));
 await h.click('Review captures');await h.advance(3000);/* existing guard: Train waits for pending raw capture windows to seal */await h.click('Train model');await h.advance(1500);await h.whenSaved();s=JSON.parse(localStorage.getItem('emg-study-session'));assert.ok(s.modelRevisionId,text(h.renderer.toJSON()));assert.equal(s.protocolState.lock.sampleIds.length,12);
 await h.click('Play');const game=h.renderer.root.findByType('gamescreen-fixture').props;assert.equal(game.expectedTrialCount,10);assert.equal(game.runOwner.purpose,'measured');assert.equal(game.tutorialPractice,undefined);assert.equal(game.officialSequence.length,10);
 const runId='synthetic-official-'+condition,startedAt=Date.now(),names={'wrist-up':'Wrist up','wrist-down':'Wrist down'};
 await h.emitGame({protocolVersion:game.protocolVersion,expectedTrialCount:10,officialSequence:game.officialSequence,runOwner:game.runOwner,condition,runKind:'official',runId,startedAt,endedAt:startedAt+26000,completionStatus:'complete',gameScore:0,difficulty:'standard',obstacleSuccess:false,outcomes:game.officialSequence.map((g,i)=>({trialIndex:i+1,attemptId:`${runId}:${i+1}`,expectedGestureId:g,expectedGestureName:names[g],result:'unknown',predictedGestureId:null,predictedGestureName:null,cueAt:startedAt+i*2500,recordingStartedAt:startedAt+i*2500,recordingEndedAt:startedAt+i*2500+2000,inferenceStartedAt:startedAt+i*2500+2000,inferenceEndedAt:startedAt+i*2500+2001,sampleCount:40}))});
 await h.whenSaved();await h.click('Submit session');await h.advance(500);await h.whenSaved();const completed=(await h.call('POST','/join',{id:h.p.id})).body;assert.equal(completed.status,'completed',text(h.renderer.toJSON()));assert.ok(h.button('Start next round'));
});
for(const condition of ['button','threshold']) test(`${condition}: joined classroom preparation saves flow5 rest then exact two isolated examples per gesture`,async t=>{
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

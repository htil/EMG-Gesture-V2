import test from 'node:test';import assert from 'node:assert/strict';import {createRequire,Module} from 'node:module';import {build} from 'esbuild';
const require=createRequire(import.meta.url),React=require('react'),{act,create}=require('react-test-renderer');
const root=new URL('../',import.meta.url).pathname;
const text=n=>typeof n==='string'?n:(n?.children??[]).map(text).join('');
async function fixture(t,extra={}){
 const oldNow=Date.now;let now=100000;Date.now=()=>now;const old=globalThis.localStorage;globalThis.localStorage={getItem:()=>null,setItem(){}};globalThis.__classroom={mounts:0,unmounts:0};
 const bundle=await build({stdin:{contents:`export {default} from './src/app/GameScreen.tsx';export {registerGameRunListener} from './src/app/study/gameHandoff.ts';`,resolveDir:root},bundle:true,platform:'node',format:'cjs',jsx:'automatic',write:false,external:['react','react/jsx-runtime'],plugins:[{name:'runner-browser-boundary',setup(p){p.onResolve({filter:/game\/main\.js$/},()=>({path:'runner',namespace:'fixture'}));p.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export function mountGame(c,o){globalThis.__classroom.mounts++;globalThis.__classroom.options=o;return()=>globalThis.__classroom.unmounts++;}export function queueGestureAction(){}export function holdForSourceRecovery(){}export function resumeAfterSourceRecovery(){}`}));}}]});
 const mod=new Module(root+'tests/classroom-mounted.cjs');mod.paths=require.resolve.paths('react');mod._compile(bundle.outputFiles[0].text,root+'tests/classroom-mounted.cjs');
 const owner={participantId:'synthetic',experimentId:'class',sessionId:'dataset',generation:1,round:1,condition:'button',modelRevisionId:'temporary',purpose:'practice',configurationDigest:'digest',deviceId:'device',classroomId:'classroom',classroomSessionId:'meeting',practiceAttemptId:'attempt'};
 let props={onExit(){},protocolVersion:'classroom-between-subject-v1',expectedTrialCount:6,trialSequence:['wrist-up','wrist-up','wrist-down','wrist-down','wrist-up','wrist-down'],condition:'button',runKind:'practice',practice:true,runOwner:owner,streamReady:true,recoveryToken:'rest',sourceEpoch:1,actionGestures:{jump:{id:'wrist-up',name:'Wrist up'},switchLane:{id:'wrist-down',name:'Wrist down'}},predictWindow:()=>({predictedGestureId:'unknown',predictedGestureName:'Unknown',confidence:0}),...extra};
 const settle=async fn=>act(async()=>{fn?.();for(let i=0;i<30;i++)await Promise.resolve();});let renderer;const runs=[];const unregister=mod.exports.registerGameRunListener(r=>runs.push(r));await settle(()=>{renderer=create(React.createElement(mod.exports.default,props),{createNodeMock:()=>({})});});
 t.after(async()=>{await settle(()=>renderer.unmount());unregister();Date.now=oldNow;globalThis.localStorage=old;});
 return {owner,runs,get options(){return __classroom.options;},get renderer(){return renderer;},settle,update:async patch=>{props={...props,...patch};await settle(()=>renderer.update(React.createElement(mod.exports.default,props)));},tick:async encounter=>{const start=now;assert.equal(__classroom.options.getRecordingProgress(encounter,1),0);now+=2000;await settle(()=>{props={...props,emgPoints:Array.from({length:41},(_,i)=>({time:start+i*50,raw:i+1}))};renderer.update(React.createElement(mod.exports.default,props));});assert.equal(__classroom.options.getRecordingProgress(encounter,1),1);return start;}};
}
for(const count of [2,10])test(`official ${count} completes only its full sample-backed planned sequence`,async t=>{
 const sequence=count===2?['wrist-up','wrist-down']:['wrist-up','wrist-up','wrist-down','wrist-down','wrist-up','wrist-up','wrist-down','wrist-down','wrist-up','wrist-down'];
 const f=await fixture(t,{runKind:'official',practice:false,expectedTrialCount:count,officialSequence:sequence});
 for(let i=1;i<=count;i++){
  const encounterId='official'+i,expectedAction=sequence[i-1]==='wrist-up'?'jump':'switch-lane';await f.tick(encounterId);
  await f.settle(()=>f.options.onQteUpdate({status:'processing',progress:1,encounterId,trialIndex:i,expectedAction,switchDirection:1}));
  await f.settle(()=>f.options.onObstacleResult({correct:false,encounterId,expectedAction,trialIndex:i}));assert.equal(f.runs.length,0);
 }
 await f.settle(()=>f.options.onLivesChange(0,3));await f.settle(()=>f.options.onRunComplete());
 assert.equal(f.runs[0].completionStatus,'complete');assert.equal(f.runs[0].outcomes.length,count);assert.deepEqual(f.runs[0].outcomes.map(o=>o.expectedGestureId),sequence);assert.equal(f.runs[0].obstacleSuccess,false);
});

test('classroom planned count is visible before the first runner update',async t=>{
 const f=await fixture(t);assert.match(text(f.renderer.toJSON()),/1 \/ 6/);
});

test('classroom launch version remains owned when later props change protocol metadata',async t=>{
 const f=await fixture(t,{runKind:'official',practice:false,expectedTrialCount:2,officialSequence:['wrist-up','wrist-down'],tutorialPractice:{status:'completed',scopeKey:'owned'}});
 await f.update({protocolVersion:undefined,expectedTrialCount:20});assert.equal(__classroom.mounts,1);assert.equal(__classroom.unmounts,0);assert.equal(f.options.runKind,'official');
});

test('new official bypasses legacy tutorial and partial exit retains launch owner',async t=>{
 const f=await fixture(t,{runKind:'official',practice:false,expectedTrialCount:2,officialSequence:['wrist-up','wrist-down'],tutorialPractice:{status:'completed',scopeKey:'saved-practice'}});
 assert.equal(f.options.runKind,'official');assert.equal(f.options.tutorial,false);assert.equal(f.options.expectedTrialCount,2);
 await f.update({onExit(){},onSecondary(){},officialSequence:['bad'],expectedTrialCount:200});
 await f.settle(()=>f.renderer.root.findAllByType('button').find(n=>n.props['aria-label']==='Back to training').props.onClick());
 assert.equal(f.runs.length,1);assert.equal(f.runs[0].completionStatus,'incomplete');assert.deepEqual(f.runs[0].runOwner,f.owner);assert.equal(f.runs[0].expectedTrialCount,2);assert.equal(__classroom.mounts,1);
});
for(const patch of [{expectedTrialCount:undefined},{expectedTrialCount:3},{trialSequence:['wrist-up','wrist-down']},{streamReady:false},{predictWindow:undefined}])test('classroom launch fails closed '+JSON.stringify(patch),async t=>{
 const f=await fixture(t,patch);assert.equal(__classroom.mounts,0);assert.equal(f.runs.length,0);
});
test('classroom interruption records an incomplete run without participant-facing manual resume',async t=>{
 const invalidated=[];const f=await fixture(t,{onRunInvalidated:reason=>invalidated.push(reason)});
 await f.update({streamReady:false,sourceEpoch:2,recoveryReady:false});
 await f.update({streamReady:false,sourceEpoch:3,recoveryReady:false});
 assert.equal(f.runs.length,1);assert.equal(f.runs[0].completionStatus,'incomplete');assert.equal(f.runs[0].invalidationReason,'Source changed');
 assert.deepEqual(invalidated,['Source changed']);
 assert.equal(f.renderer.root.findAllByProps({'aria-label':'Game signal recovery'}).length,0);
 assert.equal(f.renderer.root.findAllByType('button').some(n=>text(n)==='Resume same run'),false);
});

test('classroom completion requires ordered planned gestures, not merely the count',async t=>{
 const f=await fixture(t,{runKind:'official',practice:false,expectedTrialCount:2,officialSequence:['wrist-up','wrist-down']});
 for(let i=1;i<=2;i++) await f.settle(()=>f.options.onObstacleResult({correct:false,encounterId:'bad'+i,expectedAction:'jump',trialIndex:i}));
 await f.settle(()=>f.options.onRunComplete());assert.equal(f.runs[0].completionStatus,'incomplete');
});

test('large labelled wrist cues follow gesture actions, never lane direction',async t=>{
 const f=await fixture(t);
 for(const [expectedAction,symbol,label] of [['jump','↑','Wrist up'],['switch-lane','↓','Wrist down']]){
  await f.settle(()=>f.options.onQteUpdate({status:'ready',progress:0,expectedAction,switchDirection:-1}));
  const cue=f.renderer.root.findAll(n=>n.props['data-wrist-gesture-cue']!==undefined);
  assert.equal(cue.length,1);assert.match(text(cue[0]),new RegExp(label));
  assert.equal(cue[0].props['aria-label'],label);
  assert.equal(text(f.renderer.toJSON()).split(label).length-1,1,'one clear visible gesture label');
  assert.equal(cue[0].findByProps({'aria-hidden':true}).children[0],symbol);
 }
});

test('new classroom practice emits six sample-backed outcomes and immutable launch ownership without remount on config changes',async t=>{
 const f=await fixture(t);assert.equal(f.options.protocolVersion,'classroom-between-subject-v1');assert.equal(f.options.expectedTrialCount,6);const original=f.options;
 await f.update({expectedTrialCount:10,obstacleCount:99,onExit(){},onRunInvalidated(){},trialSequence:['bad']});assert.equal(__classroom.mounts,1);assert.equal(__classroom.unmounts,0);
 for(let i=1;i<=6;i++){const encounterId='trial'+i,expectedAction=original.trialSequence[i-1]==='wrist-up'?'jump':'switch-lane';const cue=await f.tick(encounterId);await f.settle(()=>original.onQteUpdate({status:'processing',progress:1,encounterId,trialIndex:i,expectedAction,switchDirection:1}));await f.settle(()=>original.onObstacleResult({correct:false,encounterId,expectedAction,trialIndex:i}));if(i===1)assert.equal(f.runs.length,0);assert.ok(cue);}
 f.owner.sessionId='mutated';await f.settle(()=>original.onRunComplete());assert.equal(f.runs.length,1);const run=f.runs[0];assert.equal(run.completionStatus,'complete');assert.equal(run.expectedTrialCount,6);assert.equal(run.runOwner.sessionId,'dataset');assert.equal(run.outcomes.length,6);for(const o of run.outcomes){assert.equal(o.recordingEndedAt-o.recordingStartedAt,2000);assert.equal(o.sampleCount,40);assert.equal(o.result,'unknown');}
});

test('every evaluation trial archives the exact 2 s window the classifier received and the diagnostics it computed, without altering either',async t=>{
 const received=[];let call=0;
 const debugFor=n=>({status:n===3?'unknown':'accepted',supportMargin:40+n,nearestDistance:1.5+n,classSupports:[{gestureId:'wrist-up',gestureName:'Wrist up',support:70},{gestureId:'wrist-down',gestureName:'Wrist down',support:30}],
  nearestNeighbors:[{sampleId:'s1',gestureId:'wrist-up',gestureName:'Wrist up',distance:1.5+n,support:60},{sampleId:'s2',gestureId:'wrist-down',gestureName:'Wrist down',distance:2.5+n,support:40}],features:{rms:1+n,mav:2},normalizedVector:[0.1*n,-0.2]});
 const predictWindow=points=>{call++;received.push(points);const unknown=call===3;return {predictedGestureId:unknown?'unknown':'wrist-up',predictedGestureName:unknown?'Unknown':'Wrist up',confidence:60+call,debug:debugFor(call)};};
 const f=await fixture(t,{predictWindow});const original=f.options;
 for(let i=1;i<=6;i++){const encounterId='trial'+i,expectedAction=original.trialSequence[i-1]==='wrist-up'?'jump':'switch-lane';await f.tick(encounterId);await f.settle(()=>original.onQteUpdate({status:'processing',progress:1,encounterId,trialIndex:i,expectedAction,switchDirection:1}));await f.settle(()=>original.onObstacleResult({correct:false,encounterId,expectedAction,trialIndex:i}));}
 await f.settle(()=>original.onRunComplete());
 const run=f.runs[0];assert.equal(run.outcomes.length,6);assert.equal(received.length,6);
 for(const [i,o] of run.outcomes.entries()){
  const w=o.evaluationWindow;assert.ok(w,'trial '+(i+1)+' has its window');
  assert.deepEqual(w.points,received[i],'archived points are exactly the series passed to predictWindow');
  assert.notEqual(w.points,received[i],'archive is a copy, not the live buffer');
  assert.equal(w.sampleCount,40);assert.equal(w.sampleCount,o.sampleCount);assert.equal(w.durationMs,2000);assert.equal(w.endedAt-w.startedAt,2000);
  assert.equal(w.startedAt,o.recordingStartedAt);assert.equal(w.endedAt,o.recordingEndedAt);assert.equal(w.cueAt,o.cueAt);
  const d=o.diagnostics;assert.equal(d.confidence,61+i);assert.equal(d.supportMargin,41+i);assert.equal(d.nearestDistance,2.5+i);
  assert.deepEqual(d.nearestNeighbors.map(n=>n.sampleId),['s1','s2']);assert.equal(d.predictedGestureId,o.predictedGestureId);
  assert.equal(d.abstained,i===2);assert.equal(d.status,i===2?'unknown':'accepted');
  assert.ok(o.inferenceStartedAt<=o.inferenceEndedAt,'inference stamps still bracket only the prediction call');
 }
 // Timing contract is unchanged: same exact 2000 ms recording window per trial.
 for(const o of run.outcomes)assert.equal(o.recordingEndedAt-o.recordingStartedAt,2000);
});

test('a trial with no prediction archives no fabricated diagnostics',async t=>{
 const f=await fixture(t,{predictWindow:()=>{throw new Error('model error');}});const original=f.options;
 for(let i=1;i<=6;i++){const encounterId='trial'+i,expectedAction=original.trialSequence[i-1]==='wrist-up'?'jump':'switch-lane';await f.tick(encounterId);await f.settle(()=>original.onQteUpdate({status:'processing',progress:1,encounterId,trialIndex:i,expectedAction,switchDirection:1}));await f.settle(()=>original.onObstacleResult({correct:false,encounterId,expectedAction,trialIndex:i}));}
 await f.settle(()=>original.onRunComplete());
 for(const o of f.runs[0].outcomes){assert.equal(o.result,'recording_failure');assert.equal(o.diagnostics,null);assert.ok(o.evaluationWindow,'the window the failed prediction saw is still archived');}
});

test('a recording_failure trial that never reached the processing step still carries explicit null evidence, and real evidence is never discarded',async t=>{
 // Regression for fc09e96: evidence was attached only in the processing branch, so a trial that resolved without it
 // was emitted with the evidence keys absent, and the server (correctly) refused the whole run.
 const f=await fixture(t,{predictWindow:()=>null});const o=f.options;
 for(let i=1;i<=6;i++){const encounterId='trial'+i,expectedAction=o.trialSequence[i-1]==='wrist-up'?'jump':'switch-lane';
  await f.tick(encounterId);
  if(i!==4)await f.settle(()=>o.onQteUpdate({status:'processing',progress:1,encounterId,trialIndex:i,expectedAction,switchDirection:1}));
  await f.settle(()=>o.onObstacleResult({correct:false,encounterId,expectedAction,trialIndex:i}));}
 await f.settle(()=>o.onRunComplete());
 const run=f.runs[0];assert.equal(run.outcomes.length,6);
 for(const x of run.outcomes){
  assert.equal(x.result,'recording_failure');
  assert.ok('evaluationWindow' in x&&'diagnostics' in x,`trial ${x.trialIndex}: evidence keys must always be present for classroom runs`);
  assert.equal(x.diagnostics,null,`trial ${x.trialIndex}: no prediction means no diagnostics (never fabricated)`);
 }
 const skipped=run.outcomes[3];
 assert.equal(skipped.evaluationWindow,null,'no recording window existed for the trial that skipped processing: explicit null, nothing invented');
 // Trials that did reach processing keep the window the classifier actually saw (not discarded, not replaced by null).
 for(const x of run.outcomes.filter(y=>y.trialIndex!==4)){assert.ok(x.evaluationWindow&&x.evaluationWindow.points.length>0,`trial ${x.trialIndex}: real window preserved`);}
 // The server's own rule accepts exactly what the game now emits...
 const {retainOutcomeEvidence}=await import('../server/classroom-instrumentation.mjs');
 for(const x of run.outcomes){assert.doesNotThrow(()=>retainOutcomeEvidence(x),`server accepts trial ${x.trialIndex}`);}
 // ...and stays strict: omitting the keys, or claiming a prediction without its window, is still refused.
 const bare={...skipped};delete bare.evaluationWindow;delete bare.diagnostics;
 assert.throws(()=>retainOutcomeEvidence(bare),/explicit null/);
 assert.throws(()=>retainOutcomeEvidence({...skipped,result:'wrong',predictedGestureId:'wrist-up',evaluationWindow:null,diagnostics:null}),/evaluation window/i);
});

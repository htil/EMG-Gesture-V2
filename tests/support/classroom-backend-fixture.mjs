import assert from 'node:assert/strict';
import {contextItemForSample} from './pilot-context-fixture.mjs';
import {restCalibration} from '../../src/app/study/frozenCalibration.mjs';
import {instrumentRun,syntheticCaptureTiming} from './classroom-instrumentation-fixture.mjs';
export const settings={segmentDurationMs:2000,preTriggerWindowMs:0,countdownMs:0,activityThreshold:0.2};
export const points=(start,duration,step=50)=>Array.from({length:duration/step+1},(_,i)=>({time:start+i*step,value:0.02+(i%2)*0.001,activityEnvelope:0.03+(i%2)*0.001}));
export function practiceFixture(j,{instrument=true}={}){
 const base={attemptId:j.protocolState.practice.attemptId,participantId:j.participantId,experimentId:j.experimentId,sessionId:j.sessionId,generation:j.generation,round:j.round,condition:j.condition,signalSource:'mock',channelIndex:0,createdAt:1000,settings,flowVersion:5,classroom:j.classroom,purpose:'practice',points:[]};
 const rest={...base,id:'rest-1',kind:'rest',points:points(1000,10000)};rest.calibration=restCalibration(rest);
 const captures=['wrist-up','wrist-up','wrist-down','wrist-down'].map((gestureId,i)=>({...base,id:'capture-'+i,kind:'capture',gestureId,restId:rest.id,captureProcedure:j.condition,triggerMode:j.condition,triggeredAt:12000+i*3000,completedAt:14000+i*3000,preTriggerPointCount:0,centerDurationMs:2000,captureAttemptId:'capture-attempt-'+i,points:points(12000+i*3000,1950),calibration:rest.calibration,firstCrossingAt:j.condition==='threshold'?11800+i*3000:null}));
 captures.forEach(c=>{c.captureTiming=syntheticCaptureTiming({triggeredAt:c.triggeredAt,recordingStartedAt:c.points[0].time,recordingEndedAt:c.completedAt,firstCrossingAt:c.firstCrossingAt},j.condition);});
 const sampleIds=captures.map(c=>c.id),training={...base,id:'practice-model-1',kind:'training',sampleIds,classifier:'knn',status:'success',startedAt:25000,finishedAt:26000,error:''};
 const runId='practice-run-1',names={'wrist-up':'Wrist up','wrist-down':'Wrist down'};
 const runOwner={participantId:j.participantId,experimentId:j.experimentId,sessionId:j.sessionId,generation:j.generation,round:j.round,condition:j.condition,modelRevisionId:training.id,purpose:'practice',configurationDigest:j.classroom.configurationDigest,deviceId:j.classroom.deviceId,classroomId:j.classroom.classroomId,classroomSessionId:j.classroom.classroomSessionId,practiceAttemptId:base.attemptId};
 const game={...base,id:runId,kind:'game',trainingId:training.id,sampleIds,gameScore:0,difficulty:'easy',obstacleSuccess:false,protocolVersion:j.protocolVersion,expectedTrialCount:6,trialSequence:j.practiceSequence,runId,runKind:'practice',completionStatus:'complete',modelRevisionId:training.id,runOwner,startedAt:30000,endedAt:49000,streamReady:true,outcomes:j.practiceSequence.map((g,i)=>({attemptId:runId+':'+(i+1),trialIndex:i+1,expectedGestureId:g,expectedGestureName:names[g],result:'correct',predictedGestureId:g,predictedGestureName:names[g],cueAt:30000+i*3000,recordingStartedAt:30000+i*3000,recordingEndedAt:32000+i*3000,sampleCount:40,inferenceStartedAt:32000+i*3000,inferenceEndedAt:32010+i*3000}))};
 if(instrument)instrumentRun(game);
 const completed={...base,id:'completed-1',kind:'completed',restId:rest.id,sampleIds,trainingId:training.id,gameId:game.id};
 return {base,rest,captures,training,game,completed};
}
export async function postPractice(call,j,record){const res=await call('POST','/practice',{id:j.participantId,record});assert.equal(res.status,200,JSON.stringify(res));assert.deepEqual(res.body,{ok:true,id:record.id});return res;}
export async function prepareMeasured(call,j,{skip=true,instrument=true,timing=true,stopBeforeSamples=false}={}){
 const f=practiceFixture(j),scope={participantId:j.participantId,experimentId:j.experimentId,generation:j.generation,round:j.round,sessionId:j.sessionId,condition:j.condition,classroom:j.classroom,purpose:'measured'};
 const ok=async(method,url,body)=>{const r=await call(method,url,body);assert.equal(r.status,200,JSON.stringify(r));return r;};
 if(skip&&j.protocolState.practice.status!=='not_required')await ok('POST','/protocol/practice/decision',{id:j.participantId,sessionId:j.sessionId,generation:j.generation,round:j.round,condition:j.condition,action:'skip',reason:'Synthetic backend fixture'});
 await postPractice(call,j,f.rest);
 const samples=['wrist-up','wrist-down'].flatMap((gestureId,g)=>Array.from({length:j.capturesMax},(_,n)=>{const at=30000+(g*j.capturesMax+n)*3000;const s={...scope,sampleId:`m${j.round}-${g}-${n}`,attemptId:`attempt${j.round}-${g}-${n}`,centerDurationMs:2000,gestureId,gestureLabel:gestureId,signalSource:'mock',channelIndex:0,capturedAt:at+2000,triggeredAt:at,firstCrossingAt:j.condition==='threshold'?at-100:null,recordingStartedAt:at,recordingEndedAt:at+2000,preTriggerPointCount:0,points:points(at,1950),settings,calibration:f.rest.calibration};if(timing)s.captureTiming=syntheticCaptureTiming(s,j.condition);return s;}));
 if(stopBeforeSamples)return {scope,samples,ok,f};
 await ok('POST','/collection',{id:j.participantId,items:samples.map(record=>({kind:'sample',record}))});
 const contexts=samples.map(s=>{const item=contextItemForSample(s);Object.assign(item.record,{classroom:j.classroom,purpose:'measured'});return item;});
 await ok('POST','/collection',{id:j.participantId,items:contexts});
 const revisionId='official-model-'+j.round;await ok('POST','/protocol/lock',{id:j.participantId,...scope,sampleIds:samples.map(s=>s.sampleId),revisionId});
 await ok('POST','/collection',{id:j.participantId,items:[{kind:'training',record:{...scope,revisionId,sampleIds:samples.map(s=>s.sampleId),status:'success',settings}}]});
 const joined=(await ok('POST','/join',{id:j.participantId})).body,id='official-run-'+j.round,startedAt=200000;
 const run={...scope,id,runId:id,modelRevisionId:revisionId,runKind:'official',completionStatus:'complete',protocolVersion:j.protocolVersion,expectedTrialCount:j.obstacleCount,officialSequence:joined.officialSequence,streamReady:true,signalSource:'mock',startedAt,endedAt:startedAt+j.obstacleCount*3000,recordedAt:startedAt+j.obstacleCount*3000,difficulty:'easy',gameScore:0,runOwner:{...f.game.runOwner,modelRevisionId:revisionId,purpose:'measured'},outcomes:joined.officialSequence.map((g,i)=>({trialIndex:i+1,attemptId:`${id}:${i+1}`,expectedGestureId:g,result:'unknown',predictedGestureId:null,cueAt:startedAt+i*3000,recordingStartedAt:startedAt+i*3000,recordingEndedAt:startedAt+i*3000+2000,inferenceStartedAt:startedAt+i*3000+2000,inferenceEndedAt:startedAt+i*3000+2001,sampleCount:40}))};delete run.runOwner.practiceAttemptId;
 if(instrument)instrumentRun(run);
 return {scope,samples,contexts,run,trials:joined.restored.trials,ok};
}

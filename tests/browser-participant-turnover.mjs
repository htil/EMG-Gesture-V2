// Participant turnover with an unresolved save (real Chromium, real production server, SYNTHETIC test participants, simulated signal).
// Student A records examples while the collection endpoint is failing, then Leaves; the researcher tries to start Student B on the same browser.
// Observes: what the gate shows, whether B can enter, whether A's queue survives, and what happens once saving works again.
// Run: EMG_APP_ROOT=<checkout with built dist> EMG_PLAYWRIGHT_PACKAGE=<playwright-core dir> EMG_CHROMIUM_PATH=<chrome> node tests/browser-participant-turnover.mjs
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.EMG_PLAYWRIGHT_PACKAGE);
import {spawn} from 'node:child_process';
import fs from 'node:fs';
const M=process.env.EMG_APP_ROOT,PORT=5253,PIN='turnover-synthetic',DATA=process.env.EMG_E2E_DATA||'/tmp/emg-turnover-data',OUT=process.env.EMG_E2E_OUT||'/tmp';
fs.rmSync(DATA,{recursive:true,force:true});fs.mkdirSync(DATA,{recursive:true});
const srv=spawn(process.execPath,[M+'/scripts/pilot.mjs','--production','--data-dir',DATA,'--letter','X','--host','127.0.0.1','--port',String(PORT)],{cwd:M,env:{...process.env,EMG_ADMIN_PIN:PIN},stdio:'ignore'});
for(let i=0;i<100;i++){try{if((await fetch(`http://127.0.0.1:${PORT}/`)).ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
const api=async(m,u,b)=>(await fetch(`http://127.0.0.1:${PORT}/api/study`+u,{method:m,headers:{'content-type':'application/json','x-admin-pin':PIN},body:b?JSON.stringify(b):undefined})).json();
const exp=(await api('POST','/experiments',{name:'Turnover',protocolVersion:'classroom-between-subject-v1',classroomId:'TO',classroomSessionId:'TO-1',assignedCondition:'button',capturesMin:6,capturesMax:6,obstacleCount:10})).id;
const [A,B]=(await api('POST','/participants/generate',{experimentId:exp,count:2,isTestParticipant:true})).participants.map(x=>x.id);
const b=await chromium.launch({executablePath:process.env.EMG_CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
const p=await b.newPage({viewport:{width:1368,height:912}});
const T0=Date.now(),el=()=>Math.round((Date.now()-T0)/1000)+'s',res={};
const text=async()=>(await p.locator('body').innerText()).replace(/\n+/g,' | ');
const has=async(n,exact=false)=>(await p.getByRole('button',{name:n,exact}).count())>0;
const tc=async(n,exact=false)=>{const l=p.getByRole('button',{name:n,exact}).first();if(await l.count()){await l.click({timeout:6000}).catch(()=>console.log('  clickfail',String(n)));return true;}return false;};
const queue=()=>p.evaluate(()=>{try{return JSON.parse(localStorage.getItem('emg-collection-queue')||'[]').map(x=>({pid:x.participantId,kind:x.item?.kind}));}catch{return 'unreadable';}});
const enter=async id=>{await p.goto(`http://127.0.0.1:${PORT}/`,{waitUntil:'networkidle'});await p.locator('input').first().fill(id);await p.getByLabel('Gesture practice choice').selectOption('Researcher-authorized skip').catch(()=>{});await p.getByLabel('Researcher PIN').fill(PIN).catch(()=>{});await p.getByLabel('Practice decision reason').fill('Disposable turnover test').catch(()=>{});await p.getByRole('button',{name:'Continue'}).click();await p.waitForTimeout(2500);};
const stream=async()=>{if(!(await has('Mock',true)))await p.getByText('Researcher controls').first().click().catch(()=>{});await tc('Mock',true);await p.waitForTimeout(400);await tc('Start mock stream');await p.waitForTimeout(1500);};
const failing={on:false,hits:0};
await p.route('**/api/study/collection',route=>{if(failing.on){failing.hits++;return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Synthetic outage: the study server is not accepting saves.'})});}return route.continue();});
await enter(A);await stream();
if(await has('Redo resting setup',true)&&!(await has('Begin resting recording'))){await tc('Redo resting setup');await p.waitForTimeout(1000);}
if(await has('Begin resting recording')){await tc('Begin resting recording');await p.waitForTimeout(11800);}
// one healthy example, then the outage
for(let g=0;g<6&&!/Wrist up 1 kept/.test(await text());g++){const cb=p.getByRole('button',{name:/^Capture/}).first();if(await cb.count()&&await cb.isEnabled()){await cb.click({timeout:5000}).catch(()=>{});await p.waitForTimeout(7500);}else await p.waitForTimeout(1500);}
res.beforeOutage={kept:/Wrist up (\d+) kept/.exec(await text())?.[1],queue:await queue()};console.log(el(),'A before outage',JSON.stringify(res.beforeOutage));
failing.on=true;
for(let g=0;g<8&&!/Wrist up 2 kept/.test(await text());g++){const cb=p.getByRole('button',{name:/^Capture/}).first();if(await cb.count()&&await cb.isEnabled()){await cb.click({timeout:5000}).catch(()=>{});await p.waitForTimeout(7500);}else await p.waitForTimeout(1500);}
await p.waitForTimeout(2500);
const aText=await text();
res.duringOutage={failedPosts:failing.hits,queue:await queue(),banner:(aText.match(/(not saving|could not be saved|waiting to save|save[^|]{0,80})/i)||[''])[0],captureEnabled:await (async()=>{const cb=p.getByRole('button',{name:/^Capture/}).first();return await cb.count()?await cb.isEnabled():null;})()};
console.log(el(),'A during outage',JSON.stringify(res.duringOutage));await p.screenshot({path:OUT+'/turnover-1-A-outage.png',fullPage:true});
// researcher presses Leave, then starts Student B
res.warningBanner=await p.getByRole('alert',{name:'Recordings not saved yet'}).count()>0;res.warningText=res.warningBanner?(await p.getByRole('alert',{name:'Recordings not saved yet'}).innerText()).replace(/\s+/g,' '):'';
await p.screenshot({path:OUT+'/turnover-1b-A-warning.png',fullPage:false});
console.log(el(),'warning banner on A:',res.warningBanner,'|',res.warningText.slice(0,200));
const qBefore=JSON.stringify(await queue());
await tc('Leave',true);await p.waitForTimeout(800);
res.leaveAsked=await p.getByRole('alertdialog',{name:'Leave with unsaved recordings'}).count()>0;res.stillOnSession=/\/session/.test(p.url());res.queueAfterLeaveClick=JSON.stringify(await queue())===qBefore;
console.log(el(),'Leave asked first:',res.leaveAsked,'| still on session:',res.stillOnSession,'| queue unchanged:',res.queueAfterLeaveClick);
await p.screenshot({path:OUT+'/turnover-1c-A-leave-confirm.png',fullPage:false});
await tc('Stay',true);await p.waitForTimeout(500);res.stayKept=/\/session/.test(p.url());
await tc('Leave',true);await p.waitForTimeout(500);await tc('Leave anyway',true);await p.waitForTimeout(2500);
res.afterLeaveUrl=p.url();res.afterLeaveQueue=await queue();console.log(el(),'after Leave:',p.url(),JSON.stringify(res.afterLeaveQueue));
await enter(B);const gate=await text();
res.gate={onGate:/Continue/.test(gate)&&!/Round 1/.test(gate),url:p.url(),banner:/Earlier recordings are blocking entry/.test(gate),text:(gate.match(/Earlier recordings[^|]*(\|[^|]*){0,3}/)||[''])[0].slice(0,400),queue:await queue()};
console.log(el(),'B attempt while A unresolved:',JSON.stringify(res.gate));await p.screenshot({path:OUT+'/turnover-2-B-blocked.png',fullPage:true});
// reload the browser, try B again (queue must survive a reload)
await p.reload({waitUntil:'networkidle'});res.afterReloadQueue=await queue();await enter(B);res.afterReload={url:p.url(),banner:/Earlier recordings are blocking entry/.test(await text())};
console.log(el(),'after reload:',JSON.stringify(res.afterReloadQueue),JSON.stringify(res.afterReload));
// saving works again: Retry
failing.on=false;
const retry=p.getByRole('button',{name:/Retry saving and check ID/}).first();res.retryVisible=await retry.count()>0;
if(res.retryVisible){await retry.click();await p.waitForTimeout(5000);}
res.afterRetry={url:p.url(),queue:await queue(),inSession:/Round 1/.test(await text())};console.log(el(),'after Retry:',JSON.stringify(res.afterRetry));
// server-side: A's records saved exactly once under A, nothing under B
const samples=fs.existsSync(DATA)?fs.readdirSync(DATA,{recursive:true}).filter(f=>/samples?\//.test(String(f))||/\.sample\.json$/.test(String(f))):[];
const owner={A:samples.filter(f=>String(f).includes(A)).length,B:samples.filter(f=>String(f).includes(B)).length};res.samplesByParticipant=owner;
const pa=await api('GET','/participants?experimentId='+exp);res.participants=pa.participants.map(x=>({id:x.id===A?'A':'B',status:x.status}));
console.log(el(),'files by participant',JSON.stringify(owner),JSON.stringify(res.participants));
fs.writeFileSync(OUT+'/turnover-result.json',JSON.stringify({A,B,...res},null,1));
await b.close();srv.kill();

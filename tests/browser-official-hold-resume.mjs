// Defect 2 end-to-end (real Chromium, real production server, SYNTHETIC test participant, simulated signal).
// Official game -> forced Hold -> Redo resting setup -> Resume same run -> results -> submit -> SERVER RESTART -> reload.
// Run: EMG_APP_ROOT=<checkout with built dist> EMG_PLAYWRIGHT_PACKAGE=<playwright-core dir> EMG_CHROMIUM_PATH=<chrome> node tests/browser-official-hold-resume.mjs
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.EMG_PLAYWRIGHT_PACKAGE);
import {spawn} from 'node:child_process';
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
const M=process.env.EMG_APP_ROOT;
const PORT=5251,PIN='e2e-defect2-synthetic',DATA=process.env.EMG_E2E_DATA||'/tmp/emg-e2e-data';
fs.rmSync(DATA,{recursive:true,force:true});fs.mkdirSync(DATA,{recursive:true});
let srv;const startServer=async()=>{srv=spawn(process.execPath,[M+'/scripts/pilot.mjs','--production','--data-dir',DATA,'--station','90','--host','127.0.0.1','--port',String(PORT)],{cwd:M,env:{...process.env,EMG_ADMIN_PIN:PIN},stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch(`http://127.0.0.1:${PORT}/`)).ok)return;}catch{}await new Promise(r=>setTimeout(r,200));}throw new Error('server did not start');};
const stopServer=async()=>{srv.kill();await new Promise(r=>setTimeout(r,1500));};
const api=async(m,u,b)=>(await fetch(`http://127.0.0.1:${PORT}/api/study`+u,{method:m,headers:{'content-type':'application/json','x-admin-pin':PIN},body:b?JSON.stringify(b):undefined})).json();
const snap=()=>{const o={};const w=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())w(p);else o[path.relative(DATA,p)]=crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');}};w(DATA);return o;};
const T0=Date.now(),el=()=>Math.round((Date.now()-T0)/1000)+'s';
const bad=[];const out={};
await startServer();
const exp=(await api('POST','/experiments',{name:'E2E defect 2',protocolVersion:'classroom-between-subject-v1',classroomId:'E2E',classroomSessionId:'E2E-1',assignedCondition:'button',capturesMin:6,capturesMax:6,obstacleCount:10})).id;
const ID=(await api('POST','/participants/generate',{experimentId:exp,count:1,isTestParticipant:true})).participants[0].id;
const b=await chromium.launch({executablePath:process.env.EMG_CHROMIUM_PATH,headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1368,height:912}});
p.on('response',async r=>{if(r.status()>=400){let t='';try{t=(await r.text()).slice(0,160);}catch{}const line=`${r.status()} ${r.request().method()} ${r.url().replace(/^.*\/api\/study/,'')} ${t}`;if(!/\/favicon|\.map$/.test(r.url())){bad.push(line);console.log(el(),'HTTP',line);}}});
const text=async()=>(await p.locator('body').innerText()).replace(/\n+/g,' | ');
const has=async(n,exact=false)=>(await p.getByRole('button',{name:n,exact}).count())>0;
const tc=async(n,exact=false)=>{const l=p.getByRole('button',{name:n,exact}).first();if(await l.count()){await l.click({timeout:6000}).catch(()=>console.log('  clickfail',String(n)));return true;}return false;};
const login=async()=>{await p.goto(`http://127.0.0.1:${PORT}/`,{waitUntil:'networkidle'});await p.locator('input').first().fill(ID);await p.getByLabel('Gesture practice choice').selectOption('Researcher-authorized skip').catch(()=>{});await p.getByLabel('Researcher PIN').fill(PIN).catch(()=>{});await p.getByLabel('Practice decision reason').fill('Disposable defect-2 end-to-end test').catch(()=>{});await p.getByRole('button',{name:'Continue'}).click();await p.waitForTimeout(2500);};
const stream=async()=>{if(!(await has('Mock',true)))await p.getByText('Researcher controls').first().click().catch(()=>{});await tc('Mock',true);await p.waitForTimeout(400);await tc('Start mock stream');await p.waitForTimeout(1500);};
await login();await stream();
console.log(el(),'start',(await text()).slice(0,200));
// --- resting setup, 12 measured examples, official training ---
console.log(el(),'pre-rest buttons:',(await p.locator('button:visible').allInnerTexts()).map(x=>x.replace(/\s+/g,' ')).join(' / ').slice(0,300));
if(!(await has('Begin resting recording'))&&(await has('Redo resting setup',true))){await tc('Redo resting setup');await p.waitForTimeout(1000);}
if(await has('Begin resting recording')){await tc('Begin resting recording');await p.waitForTimeout(11800);}
console.log(el(),'post-rest buttons:',(await p.locator('button:visible').allInnerTexts()).map(x=>x.replace(/\s+/g,' ')).join(' / ').slice(0,300),'|',(await text()).slice(180,520));
const kept=async()=>{const t=await text();return {u:+((t.match(/Wrist up (\d+) kept/)||[])[1]||0),d:+((t.match(/Wrist down (\d+) kept/)||[])[1]||0)};};
const sel=async g=>{await p.getByRole('button',{name:/^Wrist (up|down)$/}).first().click({timeout:4000}).catch(()=>{});await p.waitForTimeout(400);await p.getByText(g==='up'?'Wrist up':'Wrist down',{exact:true}).last().click({timeout:4000}).catch(()=>{});await p.waitForTimeout(800);};
for(const g of ['up','down']){
  if(g==='down')await sel('down');
  for(let guard=0;guard<16&&((await kept())[g==='up'?'u':'d']<6);guard++){
    const cb=p.getByRole('button',{name:/^Capture/}).first();
    if(await cb.count()&&await cb.isEnabled()){await cb.click({timeout:5000}).catch(()=>{});await p.waitForTimeout(7500);}else await p.waitForTimeout(1500);
  }
}
console.log(el(),'kept',JSON.stringify(await kept()));
await tc('Review captures');await p.waitForTimeout(2000);
for(let i=0;i<5&&!/Official model locked/.test(await text());i++){await tc('Train model',true);for(let j=0;j<7&&!/Official model locked/.test(await text());j++)await p.waitForTimeout(1000);}
out.locked=/Official model locked/.test(await text());console.log(el(),'official model locked:',out.locked);
const before=snap();
await p.getByRole('button',{name:'Play',exact:true}).first().click({timeout:8000});await p.waitForTimeout(3000);
for(const re of [/Start (official )?game/i,/Start run/i]){if(await has(re)){await tc(re);break;}}
// --- official game: force a hold ---
let held=false,rested=false,resumed=false,results=false;
for(let k=0;k<400;k++){
  const t=await text();
  if(k===4&&!held){console.log(el(),'pausing the stream to force a Hold');await tc('Pause stream');await p.waitForTimeout(4000);}
  if(/Game held/.test(t)){
    if(!held){held=true;out.heldText=(t.match(/Game held[^|]*(\|[^|]*){0,2}/)||[''])[0].slice(0,200);console.log(el(),'HELD:',out.heldText);
      await p.screenshot({path:(process.env.EMG_E2E_OUT||'/tmp')+'/e2e-held.png'});}
    if(await has('Start mock stream')){await tc('Start mock stream');await p.waitForTimeout(1500);}
    if(await has('Redo resting setup')){await tc('Redo resting setup');await p.waitForTimeout(800);}
    if(await has('Begin resting recording')){await tc('Begin resting recording');await p.waitForTimeout(11800);rested=true;console.log(el(),'rest recorded after the lock; buttons:',(await p.locator('button:visible').allInnerTexts()).map(s=>s.replace(/\s+/g,' ')).filter(x=>/Resume|resting|Redo/.test(x)).join(' / '));}
    if(await has('Resume same run')){await p.screenshot({path:(process.env.EMG_E2E_OUT||'/tmp')+'/e2e-resume-offered.png'});await tc('Resume same run');resumed=true;console.log(el(),'RESUME clicked');await p.waitForTimeout(2000);}
  }
  if(/What these results mean/.test(t)&&!(await has('Finish Run'))){results=true;break;}
  await p.waitForTimeout(1200);
}
Object.assign(out,{held,rested,resumed,results});console.log(el(),JSON.stringify(out));
if(results){await p.waitForTimeout(2000);await tc('Submit session');await p.waitForTimeout(3500);out.submitted=/Session complete/.test(await text());console.log(el(),'submitted:',out.submitted);}
const after=snap();
const added=Object.keys(after).filter(k=>!(k in before)),changed=Object.keys(before).filter(k=>k in after&&after[k]!==before[k]),removed=Object.keys(before).filter(k=>!(k in after));
console.log('FILES added since official lock:',added.length);added.forEach(f=>console.log('  +',f));console.log('CHANGED:',changed);console.log('REMOVED:',removed);
const restFiles=Object.keys(after).filter(f=>/practice[\\/].*\.json$/.test(f));
const kinds={};for(const f of restFiles){try{const j=JSON.parse(fs.readFileSync(path.join(DATA,f),'utf8'));kinds[j.kind]=(kinds[j.kind]||0)+1;}catch{}}
console.log('practice-archive record kinds:',JSON.stringify(kinds));
// --- restart / persistence ---
const lockBefore=Object.fromEntries(Object.entries(after));
await p.close();await stopServer();await startServer();console.log(el(),'server restarted');
const afterRestart=snap();console.log('data identical after restart:',JSON.stringify(afterRestart)===JSON.stringify(after));
const p2=await b.newPage({viewport:{width:1368,height:912}});
p2.on('response',async r=>{if(r.status()>=400&&!/favicon/.test(r.url())){const l=`${r.status()} ${r.request().method()} ${r.url().replace(/^.*\/api\/study/,'')}`;bad.push('after-restart '+l);console.log('HTTP after restart',l);}});
await p2.goto(`http://127.0.0.1:${PORT}/`,{waitUntil:'networkidle'});await p2.locator('input').first().fill(ID);await p2.getByRole('button',{name:'Continue'}).click();await p2.waitForTimeout(3500);
const t2=(await p2.locator('body').innerText()).replace(/\n+/g,' | ');out.afterRestartState=t2.slice(0,220);console.log('AFTER RESTART page:',out.afterRestartState);
await p2.screenshot({path:(process.env.EMG_E2E_OUT||'/tmp')+'/e2e-after-restart.png'});
const st=await api('GET','/admin/participants/'+ID).catch(()=>null);
console.log('HTTP errors seen:',JSON.stringify(bad));
fs.writeFileSync((process.env.EMG_E2E_OUT||'/tmp')+'/e2e-defect2-result.json',JSON.stringify({out,bad,added,changed,removed,kinds,dataIdenticalAfterRestart:JSON.stringify(afterRestart)===JSON.stringify(after)},null,1));
await b.close();srv.kill();

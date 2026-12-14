// Exercise the offline fixture profile created by verify-account-cycle.cjs.
const {app,webContents,powerMonitor}=require('electron');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const [build,profile,secondsArg]=process.argv.slice(2);
const duration=Number(secondsArg||7200);
const ids=JSON.parse(fs.readFileSync(path.join(profile,'bira-fixture-accounts.json')));
process.env.BIRA_TEST_HIDDEN='1';process.env.BIRA_TEST_PROFILE=profile;
app.setAppPath(build);app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.on('session-created',ses=>ses.protocol.handle('https',()=>new Response(require('./workspace-fixture.cjs'),{headers:{'Content-Type':'text/html; charset=utf-8'}})));
require(path.join(build,'dist/main/index.bundle.cjs'));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const stop=setTimeout(()=>app.exit(2),(duration+90)*1000);
app.whenReady().then(async()=>{
 let shell;
 for(let i=0;i<200;i++){shell=webContents.getAllWebContents().find(w=>w.getURL().endsWith('/shell/index.html')&&!w.isLoading());if(shell)break;await wait(50)}
 assert(shell);
 const invoke=(name,...args)=>shell.executeJavaScript('window.adrShell['+JSON.stringify(name)+'](...'+JSON.stringify(args)+')');
 await invoke('show','service:'+ids.first);
 const initial=await invoke('getState');
 const cycle=[ids.first,ids.second,...initial.services.filter(s=>['gmail','calendar','browser'].includes(s.kind)).map(s=>s.id)];
 if(cycle.length<3){await invoke('addService','gmail','Correio de teste');cycle.push(...(await invoke('getState')).services.filter(s=>['gmail','calendar'].includes(s.kind)).map(s=>s.id))}
 const until=Date.now()+duration*1000;
 let count=0;
 while(Date.now()<until){
   const id=cycle[count%cycle.length];await invoke('show','service:'+id);
   const state=await invoke('getState');assert.equal(state.activeSurface,'service:'+id);
   if(id===ids.first||id===ids.second) {
     const expected=id===ids.first?'one':'two';
     const storage=id===ids.first?ids.firstPath:ids.secondPath;
     const wc=webContents.getAllWebContents().find(w=>!w.isDestroyed()&&w.session.getStoragePath()===storage&&w.getURL().startsWith('https://web.whatsapp.com/'));
     if(wc&&!wc.isLoading())assert.equal(await wc.executeJavaScript('localStorage.getItem("bira-account")'),expected);
   }
   if(count%24===12){await invoke('setPrivacy',ids.first,'discreet');await invoke('setPrivacy',ids.first,'normal');}
   if(count===30){powerMonitor.emit('suspend');powerMonitor.emit('resume');await invoke('restorePrivacy');}
   if(count%12===0){
     const metrics=app.getAppMetrics();
     console.log(JSON.stringify({step:count,elapsedS:Math.round(duration-(until-Date.now())/1000),processes:metrics.length,ramMiB:Math.round(metrics.reduce((sum,m)=>sum+m.memory.workingSetSize,0)/1024),cpu:metrics.reduce((sum,m)=>sum+m.cpu.percentCPUUsage,0)}));
   }
   count++;await wait(Math.max(0,Math.min(10000,until-Date.now())));
 }
 console.log('PASS: '+duration+' s, '+count+' trocas e verificações de conta.');
}).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{clearTimeout(stop);app.exit(process.exitCode||0)});


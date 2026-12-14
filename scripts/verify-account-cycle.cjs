const {app,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const html=require('./workspace-fixture.cjs');
const [build,profile,phase]=process.argv.slice(2);
const stateFile=path.join(profile,'bira-fixture-accounts.json');
process.env.BIRA_TEST_HIDDEN='1';process.env.BIRA_TEST_PROFILE=profile;
app.setAppPath(build);
app.on('session-created',ses=>ses.protocol.handle('https',()=>new Response(html,{headers:{'Content-Type':'text/html;charset=utf-8'}})));
require(path.join(build,'dist/main/index.bundle.cjs'));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn) {
  for(let i=0;i<200;i++){const value=await fn();if(value)return value;await wait(40)}
  throw Error('Tempo de espera excedido');
}
const timeout=setTimeout(()=>app.exit(2),60000);
app.whenReady().then(async()=>{
  const shell=await until(()=>webContents.getAllWebContents().find(w=>w.getURL().endsWith('/shell/index.html')&&!w.isLoading()));
  const invoke=(name,...args)=>shell.executeJavaScript('window.adrShell['+JSON.stringify(name)+'](...'+JSON.stringify(args)+')');
  let ids;
  const open=async(id,marker)=>{
    await invoke('show','service:'+id);
    const state=await invoke('getState');assert.equal(state.activeSurface,'service:'+id);
    const page=await until(()=>webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://web.whatsapp.com/')&&!w.isLoading()&&w.session.getStoragePath()===marker));
    return page;
  };
  if(phase==='create'){
    const initial=await invoke('getState'), first=initial.services.find(s=>s.kind==='whatsapp');
    await invoke('show','service:'+first.id);
    const wa=await until(()=>webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://web.whatsapp.com/')&&!w.isLoading()));
    await wa.executeJavaScript('localStorage.setItem("bira-account","one")');
    const firstPath=wa.session.getStoragePath();
    await invoke('addService','whatsapp','Conta sintética 2');
    const second=(await invoke('getState')).services.find(s=>s.name==='Conta sintética 2');
    assert(second);
    const other=await until(()=>webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://web.whatsapp.com/')&&!w.isLoading()&&w.session.getStoragePath()!==firstPath));
    assert.equal(await other.executeJavaScript('localStorage.getItem("bira-account")'),null);
    await other.executeJavaScript('localStorage.setItem("bira-account","two")');
    const secondPath=other.session.getStoragePath();
    await invoke('createWorkspace','Workspace sintético','#4070a0');
    const ws=(await invoke('getState')).workspaces.find(s=>s.name==='Workspace sintético');
    assert((await invoke('moveService',second.id,ws.id)).ok);
    ids={first:first.id,second:second.id,ws:ws.id,firstPath,secondPath};
    fs.writeFileSync(stateFile,JSON.stringify(ids));
    wa.session.flushStorageData();other.session.flushStorageData();
  } else ids=JSON.parse(fs.readFileSync(stateFile));
  for(const [id,storage,value] of [[ids.first,ids.firstPath,'one'],[ids.second,ids.secondPath,'two']]){
    const page=await open(id,storage);
    assert.equal(await page.executeJavaScript('localStorage.getItem("bira-account")'),value);
  }
  const current=await invoke('getState');
  assert.equal(current.activeWorkspaceId,ids.ws);
  assert(current.services.some(s=>s.id===ids.second));
  assert(!current.services.some(s=>s.id===ids.first));
  console.log('PASS: '+phase+' — duas contas, partições e mudança de workspace.');
}).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{clearTimeout(timeout);app.exit(process.exitCode||0)});


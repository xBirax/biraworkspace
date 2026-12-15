// Offline packaged BiraWorkspace vs Edge. Run with the same synthetic input and no real accounts.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const measure=require('./media-loopback.cjs'),html=require('./workspace-fixture.cjs');
const {tone,analyze}=require('./audio-lab.cjs');
const [product,mode,duration]=process.argv.slice(2),seconds=Number(duration);
if(!['focus','background','language'].includes(mode)||!(seconds>0&&seconds<=600))throw Error('Modo/duração inválidos');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'bira-media-lab-'));
const file=path.join(temp,'tone.wav');tone(file);
const args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+file,'--autoplay-policy=no-user-gesture-required'];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const deadline=setTimeout(()=>{console.error('Timeout');process.exit(2)},(seconds+100)*1000);
let finish;
async function setupBira() {
  const {app,webContents}=require('electron');
  const build=path.resolve(product);
  process.env.BIRA_TEST_PROFILE=temp;process.env.BIRA_TEST_HIDDEN='1';app.setAppPath(build);
  for(const arg of args){const i=arg.indexOf('=');app.commandLine.appendSwitch(arg.slice(2,i<0?undefined:i),i<0?undefined:arg.slice(i+1))}
  app.on('session-created',ses=>ses.protocol.handle('https',()=>new Response(html,{headers:{'Content-Type':'text/html;charset=utf-8'}})));
  require(path.join(build,'dist/main/index.bundle.cjs'));
  finish=()=>app.exit(process.exitCode||0);
  await app.whenReady();
  async function find(match){
    for(let i=0;i<250;i++){const wc=webContents.getAllWebContents().find(w=>match(w.getURL())&&!w.isLoading());if(wc)return wc;await wait(40);}
    throw Error('View ausente');
  }
  const shell=await find(u=>u.endsWith('/shell/index.html'));
  const invoke=(name,...params)=>shell.executeJavaScript('window.adrShell['+JSON.stringify(name)+'](...'+JSON.stringify(params)+')');
  const wa=(await invoke('getState')).services.find(s=>s.kind==='whatsapp');
  await invoke('show','service:'+wa.id);
  const wc=await find(u=>u.startsWith('https://web.whatsapp.com/'));
  wc.session.setPermissionRequestHandler((_w,p,cb)=>cb(p==='media'));
  wc.session.setPermissionCheckHandler((_w,p)=>p==='media');
  const fixtureVisibility=await require('./fixture-visibility.cjs')(wc);
  await fixtureVisibility(true);
  if(mode==='language')await invoke('setTranslation',wa.id,true);
  return {js:s=>wc.executeJavaScript(s),visibility:async visible=>{await invoke('show',visible?'service:'+wa.id:'settings');await fixtureVisibility(visible)}};
}
async function setupEdge(){
  const {chromium}=require(process.env.BIRA_PLAYWRIGHT);
  const browser=await chromium.launch({channel:'msedge',headless:true,args});
  finish=()=>browser.close();
  const ctx=await browser.newContext({permissions:['microphone']});
  await ctx.route('**/*',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:html}));
  const page=await ctx.newPage(), other=await ctx.newPage();
  await page.goto('https://web.whatsapp.com/');await page.bringToFront();
  return {js:s=>page.evaluate(s),visibility:visible=>(visible?page:other).bringToFront()};
}
(async()=>{
  const client=await (product==='edge'?setupEdge():setupBira());
  const run=client.js('('+measure.toString()+')('+seconds+').catch(e=>({failure:e.name+" "+e.message}))');
  let toggles=0, voiceTimer, voiceBusy=false, voiceRuns=0;
  const voiceAbort=new AbortController();
  const voiceDir=process.env.BIRA_AUDIO_FIXTURES;
  let voice;
  const voiceTask=async()=>{
    if(voiceBusy || voiceAbort.signal.aborted)return;
    voiceBusy=true;
    try {
      const pcm=fs.readFileSync(path.join(voiceDir,'voice-pt-br-10.pcm'));
      await voice.transcribePcm(pcm,voiceAbort.signal,'auto');
      voiceRuns++;
    } catch(error) { if(!voiceAbort.signal.aborted)console.error(error.message) }
    finally {voiceBusy=false}
  };
  if(mode==='language' && voiceDir){
    voice=await import(require('node:url').pathToFileURL(path.resolve(__dirname,'../apps/desktop/dist/main/local-transcription.js')).href);
    void voiceTask();voiceTimer=setInterval(voiceTask,15000);
  }
  const timer=setInterval(async()=>{
    if(mode==='focus')return;
    try {
      if(mode==='language')await client.js('document.querySelector("#feed").scrollBy(0,180);true');
      await client.visibility(++toggles%2===0);
    }catch(e){console.error(e.message)}
  },2500);
  let result; try { result=await run; } finally {clearInterval(timer);clearInterval(voiceTimer);voiceAbort.abort();voice?.closeLocalTranscription();}
  if(result.failure)throw Error(result.failure);
  const [local,remote]=result.recordings.map(analyze);delete result.recordings;
  console.log(JSON.stringify({mode,seconds,product,toggles,voiceRuns,...result,local,remote}));
  if(!local.validSignal||!remote.validSignal||Math.abs(remote.seconds-seconds)>1)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{clearTimeout(deadline);await finish?.()});


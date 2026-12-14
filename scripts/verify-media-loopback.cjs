const {app,BrowserWindow,session,WebContentsView}=require('electron');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const measure=require('./media-loopback.cjs');
const root=path.resolve(__dirname,'../apps/desktop');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'bira-loopback-'));
app.setPath('userData',temp);
const file=path.join(temp,'tone.wav');
const {tone,analyze}=require('./audio-lab.cjs');
tone(file);
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
app.commandLine.appendSwitch('use-file-for-fake-audio-capture',file);
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
const seconds=Number(process.env.BIRA_AUDIO_SECONDS||12);
const timeout=setTimeout(()=>app.exit(2),(seconds+45)*1000);
app.whenReady().then(async()=>{
  const ses=session.fromPartition('bira-call-test');
  ses.setPermissionRequestHandler((_wc,permission,done)=>done(permission==='media'));
  ses.setPermissionCheckHandler((_wc,permission)=>permission==='media');
  ses.protocol.handle('https',()=>new Response('<!doctype html><p>Loopback</p>',{headers:{'Content-Type':'text/html'}}));
  const host=new BrowserWindow({show:false});
  const view=new WebContentsView({webPreferences:{session:ses,sandbox:true,preload:path.join(root,'dist/preload/form-activity-preload.cjs')}});
  host.contentView.addChildView(view);view.setBounds({x:0,y:0,width:600,height:400});
  const wc=view.webContents;
  const {SessionMedia}=await import(pathToFileURL(path.join(root,'dist/main/session-media.js')).href);
  const media=new SessionMedia();
  let front=true;
  const apply=()=>wc.setBackgroundThrottling(!front&&!media.protected(wc,false));
  media.observe(wc,apply);
  await wc.loadURL('https://web.whatsapp.com/');
  let flips=0;
  const timer=setInterval(()=>{front=!front;view.setVisible(front);apply();flips++},1500);
  try {
    const report=await wc.executeJavaScript('('+measure.toString()+')('+seconds+').catch(e=>({failure:e.name+" "+e.message,stack:e.stack}))');
    if(report.failure) throw Error(report.failure);
    const [local,remote]=report.recordings.map(analyze);
    delete report.recordings;
    console.log(JSON.stringify({...report,flips,local,remote}));
    if(!local.validSignal||!remote.validSignal||Math.abs(remote.seconds-seconds)>1)process.exitCode=1;
  } finally {clearInterval(timer);wc.close();host.destroy();}
}).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{clearTimeout(timeout);app.exit(process.exitCode||0)});


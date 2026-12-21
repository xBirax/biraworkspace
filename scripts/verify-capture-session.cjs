// Isolated local fixture. The native microphone is never opened.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {pathToFileURL} = require('node:url');
const {app, BrowserWindow, session} = require('electron');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bira-media-test-'));
app.setPath('userData',profile);
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
app.whenReady().then(async () => {
  const root = path.resolve(__dirname,'../apps/desktop/dist');
  const {SessionMedia} = await import(pathToFileURL(path.join(root,'main/session-media.js')).href);
  const ses = session.fromPartition('media-test');
  ses.protocol.handle('https',()=>new Response('<!doctype html><title>Gravação de teste</title>',{headers:{'Content-Type':'text/html'}}));
  const view = new BrowserWindow({show:false,webPreferences:{
    session:ses,preload:path.join(root,'preload/form-activity-preload.cjs'),sandbox:true,contextIsolation:true
  }});
  const contents = view.webContents;
  const media = new SessionMedia();
  const states = [];
  let foreground = true;
  const refresh = () => {
    const protectedNow = media.protected(contents,false);
    states.push(protectedNow);
    contents.setBackgroundThrottling(!foreground && !protectedNow);
  };
  media.observe(contents,refresh);
  const js = code => contents.executeJavaScript(code);
  const expectState = async expected => {
    const end = Date.now()+5000;
    while (Date.now()<end && media.protected(contents,false)!==expected) await pause(20);
    assert.equal(media.protected(contents,false),expected);
  };
  const host = process.argv[2] || 'web.whatsapp.com';
  assert(['web.whatsapp.com', 'teams.cloud.microsoft'].includes(host));
  await view.loadURL('https://' + host + '/');
  await expectState(false);
  await js(`(async()=>{
    window.stream = await navigator.mediaDevices.getUserMedia({audio:true});
    window.copy=stream.clone();
    window.recorder=new MediaRecorder(copy);
    window.recorded=new Promise(resolve=>recorder.ondataavailable=e=>resolve(e.data.size));
    recorder.start();
    return true;
  })()`);
  await expectState(true);
  foreground=false; refresh();
  assert.equal(contents.backgroundThrottling,false);
  await js('stream.getTracks()[0].stop()');
  await pause(1100);
  await expectState(true);
  const recordedBytes = await js('recorder.stop();recorded');
  assert.ok(recordedBytes>0);
  await js('copy.getTracks()[0].stop()');
  await expectState(false);
  assert.equal(contents.backgroundThrottling,true);
  console.log(JSON.stringify({host,silentRecordingProtected:true,cloneProtected:true,returnedToIdle:true,recordedBytes,states}));
  view.destroy();
}).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>app.exit(process.exitCode||0));


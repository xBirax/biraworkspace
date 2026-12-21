// Isolate PCM conversion from decoding and model initialization in a real Chromium renderer.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'bira-pcm-')));
const reader = fs.readFileSync(path.join(path.resolve(process.argv[2]), 'dist/preload/read-voice.js'), 'utf8');

app.whenReady().then(async () => {
  const win = new BrowserWindow({show:false, webPreferences:{backgroundThrottling:false}});
  win.webContents.session.protocol.handle('https', () => new Response(
    '<main id="main"><div data-id="false_test"></div><div contenteditable></div></main>',
    {headers:{'Content-Type':'text/html'}}
  ));
  await win.loadURL('https://web.whatsapp.com/');
  const result = await win.webContents.executeJavaScript(`(async () => {
    const length = 120 * 16000;
    const channel = new Float32Array(length);
    for(let i=0; i<length; i++) channel[i]=(i%128 - 64)/128;
    const id = 'false_test';
    window.WPP={isReady:true,chat:{
      getActiveChat:async()=>({id:{_serialized:'fixture'}}),
      getMessageById:async()=>({type:'ptt', id:{_serialized:id}}),
      downloadMedia:async()=>new Blob(['fixture']),
    }};
    let edit, started, delay, completed=false, editDuringConversion;
    window.OfflineAudioContext = class {
      async decodeAudioData() {
        started=performance.now();
        edit=scheduler.postTask(()=>{
          document.querySelector('[contenteditable]').textContent='a';
          delay=performance.now()-started;
          editDuringConversion=!completed;
        }, {priority:'user-blocking'});
        return {duration:120,numberOfChannels:2,length,getChannelData:()=>channel};
      }
    };
    const result=await (${reader})(id,new AbortController().signal);
    completed=true;
    const totalMs=performance.now()-started;
    await edit;
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',result.pcm));
    return {inputDelayMs:delay,totalMs,editDuringConversion,pcmBytes:result.pcm.byteLength,
      sha256:Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')};
  })()`);
  console.log(JSON.stringify(result));
}).catch(error=>{console.error(error);process.exitCode=1}).finally(()=>app.exit(process.exitCode||0));

// Measure the production IPC path with an empty, local WhatsApp conversation.
const { app, ipcMain, webContents } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const spanishCases = ['Buenas tardes', '¿Qué tal?', 'Hasta pronto', '¿Puedes confirmar la fecha de entrega?',
  'Quisiera saber si el envío llegará a tiempo', 'Gracias por avisarme', '¿Cuánto cuesta el envío?',
  'por favor', 'que tal', 'de nada', 'Nos vemos', 'Bom dia'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bira-wa-idioma-'));
const build = path.resolve(process.argv[2]);
process.env.BIRA_TEST_PROFILE = profile;
process.env.BIRA_TEST_HIDDEN = '1';
if (['--silence','--spanish-ui','--spanish-voice'].includes(process.argv[3])) {
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
}
app.setAppPath(build);
const probe = path.join(profile, 'language-probe.cjs');
fs.writeFileSync(probe, `
  const {ipcRenderer}=require('electron');
  ipcRenderer.on('fixture:measure', async () => {
    try {
      if (${process.argv[3] === '--spanish'}) {
        const phrases = ${JSON.stringify(spanishCases)};
        const spanish=[];
        for (const text of phrases) {
          const start=performance.now();
          const reply=await ipcRenderer.invoke('bira:translate-text',text,'pt');
          if(reply.error || typeof reply.text !== 'string') throw Error('Resposta do tradutor indisponível');
          spanish.push({ms:performance.now()-start,translated:!reply.unchanged && reply.text!==text});
        }
        ipcRenderer.send('fixture:measured',{spanish});
        return;
      }
      const samples=[];
      let firstMs;
      for(let i=0;i<40;i++) {
        const text='👍 '+i+' https://example.test/rota';
        let start=performance.now();
        const reply=await ipcRenderer.invoke('bira:translate-text',text,'pt');
        if(!reply.unchanged || reply.text!==text)throw Error('Texto alterado');
        if(!i)firstMs=performance.now()-start;
        start=performance.now();
        const chat=await ipcRenderer.invoke('bira:translation-chat');
        if(!chat?.key)throw Error('Conversa ausente');
        samples.push(performance.now()-start);
      }
      samples.sort((a,b)=>a-b);
      ipcRenderer.send('fixture:measured',{firstMs,contextP50:samples[19],contextP95:samples[37],n:samples.length});
    } catch(e) { ipcRenderer.send('fixture:measured',{error:e.message}); }
  });
`);
app.on('session-created', ses => {
  ses.registerPreloadScript({type:'frame', filePath:probe});
  ses.protocol.handle('https', () => new Response(
    ['--spanish-ui','--spanish-voice'].includes(process.argv[3]) ? require('./workspace-fixture.cjs') : '<div id="main"></div><script>window.WPP={isReady:true,chat:{downloadMedia(){},async getActiveChat(){return {id:{_serialized:"123@c.us"}}}}};</script>',
    {headers:{'Content-Type':'text/html;charset=utf-8'}}
  ));
});
require(path.join(build,'dist/main/index.bundle.cjs'));
async function until(fn) {
  for(let i=0;i<400;i++){const result=fn();if(result)return result;await new Promise(r=>setTimeout(r,50));}
  throw Error('View ausente');
}
const timeout=setTimeout(()=>app.exit(2),40000);
app.whenReady().then(async()=>{
  const find = matcher => until(()=>webContents.getAllWebContents().find(w=>!w.isLoading()&&matcher(w.getURL())));
  const shell=await find(url=>url.endsWith('/shell/index.html'));
  const invoke=(method,...args)=>shell.executeJavaScript('window.adrShell['+JSON.stringify(method)+'](...'+JSON.stringify(args)+')');
  const service=(await invoke('getState')).services.find(s=>s.kind==='whatsapp');
  await invoke('show','service:'+service.id);
  const page=await find(url=>url.startsWith('https://web.whatsapp.com/'));
  assert((await invoke('setTranslation',service.id,true)).ok);
  const measured=new Promise(resolve=>ipcMain.once('fixture:measured',(event,result)=>{
    assert.equal(event.sender,page);
    resolve(result);
  }));
  page.send('fixture:measure');
  const result=await measured;
  assert(!result.error, result.error);
  if (process.argv[3] === '--spanish-ui') {
    const visible = await require('./fixture-visibility.cjs')(page);
    await page.executeJavaScript("document.querySelector('#feed').replaceChildren()");
    await visible(true);
    result.bubbles = [];
    for (const [index, text] of spanishCases.slice(0, 7).entries()) {
      await new Promise(resolve => setTimeout(resolve, 250));
      await page.executeJavaScript(`(async () => {
        const feed = document.querySelector('#feed');
        const row = document.createElement('div');
        row.setAttribute('role','row');
        const box = document.createElement('div');
        box.dataset.id = 'false_es_' + ${index};
        const content = document.createElement('span');
        content.className='selectable-text'; content.textContent=${JSON.stringify(text)};
        box.append(content); row.append(box);
        feed.replaceChildren(row);
        return {box:true};
      })()`);
      await require('./click-transcribe.cjs')(page,'#feed','[data-bira-translation] button');
      const observation = await page.executeJavaScript(`(async () => {
        const box = document.querySelector('#feed [data-id]');
        const start = performance.now();
        while (performance.now() - start < 2000) {
          const tag = box.querySelector('[data-bira-translation] strong');
          if (tag && tag.parentElement.textContent.length > tag.textContent.length) {
            return {translated:true, ms:performance.now()-start};
          }
          await new Promise(resolve=>setTimeout(resolve,10));
        }
        return {translated:false};
      })()`);
      result.bubbles.push(observation);
    }
  }
  if (process.argv[3] === '--spanish-voice') {
    const visible = await require('./fixture-visibility.cjs')(page);
    await page.executeJavaScript("document.querySelector('#feed').replaceChildren()");
    await visible(true);
    assert((await invoke('setAudioLanguage', service.id, 'auto')).ok);
    assert((await invoke('setTranscription', service.id, true)).ok);
    const wav = fs.readFileSync(path.join(process.argv[4], 'voice-es-10.wav')).toString('base64');
    await page.executeJavaScript(`(() => {
      const bytes=Uint8Array.from(atob(${JSON.stringify(wav)}), c=>c.charCodeAt(0));
      window.WPP.chat.getMessageById=async id=>({type:'ptt',duration:10,id:{_serialized:id}});
      window.WPP.chat.downloadMedia=async()=>new Blob([bytes],{type:'audio/wav'});
    })()`);
    result.voiceEs=[];
    for(let i=0;i<7;i++) {
      await new Promise(resolve=>setTimeout(resolve,300));
      await page.executeJavaScript(`(() => {
        const bubble=document.createElement('div');
        bubble.dataset.id='false_voice_es_'+${i};
        bubble.innerHTML='<span data-icon="ptt">Ouvir</span>';
        document.querySelector('#feed').replaceChildren(bubble);
      })()`);
      await require('./click-transcribe.cjs')(page,'#feed');
      const sample=await page.executeJavaScript(`(async () => {
        const bubble=document.querySelector('#feed > div');
        const start=performance.now();
        while(performance.now()-start<10000){
          const node=bubble.querySelector('[data-bira-transcript]');
          if(node && !['manual','pending','queued'].includes(node.dataset.state)){
            return {state:node.dataset.state,text:node.textContent,ms:performance.now()-start,
              spanish:/mañana|reunión/i.test(node.textContent)};
          }
          await new Promise(resolve=>setTimeout(resolve,10));
        }
        throw Error('Transcrição não apareceu em dez segundos');
      })()`);
      assert(sample.state==='ready' && sample.spanish,'A transcrição deveria conter a fala em espanhol '+JSON.stringify(sample));
      result.voiceEs.push(sample);
    }
  }
  if (process.argv[3] === '--silence') {
    const visible = await require('./fixture-visibility.cjs')(page);
    await visible(true);
    assert((await invoke('setTranscription',service.id,true)).ok);
    const wav = Buffer.alloc(44 + 32000);
    wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(16000,24); wav.writeUInt32LE(32000,28);
    wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34);
    wav.write('data',36); wav.writeUInt32LE(32000,40);
    await page.executeJavaScript(`(() => {
      window.testDownloads=0;
      window.WPP.chat.getMessageById=async id=>({type:'ptt',duration:1,id:{_serialized:id}});
      const bytes=Uint8Array.from(atob(${JSON.stringify(wav.toString('base64'))}),c=>c.charCodeAt(0));
      window.WPP.chat.downloadMedia=async()=>{window.testDownloads++;return new Blob([bytes],{type:'audio/wav'})};
      window.mountVoice=()=>{
        document.querySelector('#main').innerHTML='<div data-id="false_silent"><span data-icon="ptt">Voz</span></div>';
      };
      mountVoice();
    })()`);
    for(let render=0;render<2;render++) {
      if(render) await page.executeJavaScript('mountVoice()');
      if(!render) await require('./click-transcribe.cjs')(page);
      assert.equal(await page.executeJavaScript('window.testDownloads'),render,'Nada deve ser baixado antes do clique');
      let label;
      for(let i=0;i<100;i++) {
        label=await page.executeJavaScript("document.querySelector('[data-bira-transcript][data-state=silent]')?.textContent");
        if(label)break;
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      assert.equal(label,'Áudio sem sinal para transcrever.', JSON.stringify(await page.executeJavaScript("({state:document.querySelector('[data-bira-transcript]')?.dataset.state,downloads:window.testDownloads,hidden:document.hidden,height:document.querySelector('[data-id]')?.offsetHeight})")));
    }
    result.silentDownloads=await page.executeJavaScript('window.testDownloads');
    assert.equal(result.silentDownloads,1);
  }
  console.log(JSON.stringify(result));
}).catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{clearTimeout(timeout);app.exit(process.exitCode||0)});

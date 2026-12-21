// Runs the packaged main process and service preloads with a disposable offline profile.
const {app,webContents}=require('electron');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {performance}=require('node:perf_hooks');
const assert=require('node:assert/strict');
const html=require('./workspace-fixture.cjs');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const build=path.resolve(process.argv[2]);
process.env.BIRA_TEST_HIDDEN='1';
process.env.BIRA_TEST_PROFILE=fs.mkdtempSync(path.join(os.tmpdir(),'bira-workspace-bench-'));
const translationOff = process.argv[4] === '--translation-off';
const seconds = Number(process.argv[3] || 0);
if (seconds && (!Number.isInteger(seconds) || seconds < 12 || seconds > 600)) throw Error('Duração inválida');
if (seconds) {
  const wav = path.join(process.env.BIRA_TEST_PROFILE, 'tone.wav');
  require('./audio-lab.cjs').tone(wav);
  for (const flag of ['use-fake-device-for-media-stream', 'use-fake-ui-for-media-stream']) app.commandLine.appendSwitch(flag);
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', wav);
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
}
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
app.setAppPath(build);
app.on('session-created',ses=>ses.protocol.handle('https',()=>new Response(html,{headers:{'Content-Type':'text/html;charset=utf-8'}})));
require(path.join(build,'dist/main/index.bundle.cjs'));
const timeout=setTimeout(()=>app.exit(2),(seconds+120)*1000);
const pct=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*p)-1];
async function findPage(match) {
  for(let i=0;i<200;i++){const page=webContents.getAllWebContents().find(w=>match(w.getURL())&&!w.isLoading());if(page)return page;await wait(50);}
  throw Error('Página do ensaio indisponível');
}
app.whenReady().then(async()=>{
  const shell=await findPage(url=>url.endsWith('/shell/index.html'));
  const invoke=(method,...args)=>shell.executeJavaScript('window.adrShell['+JSON.stringify(method)+'](...'+JSON.stringify(args)+')');
  const state=await invoke('getState');
  const wa=state.services.find(s=>s.kind==='whatsapp');
  let other;
  if (seconds) {
    other = (await invoke('addCustomSite','Aba de teste','https://segunda.example/')).id;
    await findPage(url => url.startsWith('https://segunda.example/'));
    await invoke('setTranslation',wa.id,false);
  }
  await invoke('show','service:'+wa.id);
  const page=await findPage(url=>url.startsWith('https://web.whatsapp.com/'));
  const visible = await require('./fixture-visibility.cjs')(page);
  await visible(true);
  let recording;
  if (seconds) {
    page.session.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'));
    page.session.setPermissionCheckHandler((_wc, perm) => perm === 'media');
    recording = page.executeJavaScript('(' + require('./media-loopback.cjs').toString() + ')(' + seconds + ')');
    const deadline = performance.now() + 10000;
    while (!await page.executeJavaScript('!!window.biraRecording')) {
      if (performance.now() > deadline) throw Error('Gravação não iniciou');
      await wait(20);
    }
  }
  await invoke('setTranslation',wa.id,!translationOff);
  console.log('fixture',await page.executeJavaScript('({hidden:document.hidden,rows:document.querySelectorAll("#main [role=row]").length,rect:document.querySelector("#feed")?.getBoundingClientRect().height,title:document.title})'));

  const first=performance.now();
  const firstResult = translationOff ? null : (async () => {
  while(!await page.executeJavaScript('!!document.querySelector("[data-bira-translation] button")')) {
    if(performance.now()-first>20000) throw Error('Nenhum botão Traduzir no histórico');
    await wait(25);
  }
  assert.equal(await page.executeJavaScript('!!document.querySelector("[data-bira-translation] strong")'),false,'Nada deve ser traduzido antes do clique');
  await require('./click-transcribe.cjs')(page,'','[data-bira-translation] button');
  while(!await page.executeJavaScript('!!document.querySelector("[data-bira-translation] strong")')) {
    if(performance.now()-first>20000) throw Error('Nenhuma tradução no histórico: '+await page.executeJavaScript(`JSON.stringify({tags:document.querySelectorAll('[data-bira-translation]').length,hidden:document.hidden,header:document.querySelector('header')?.textContent})`) );
    await wait(25);
  }
  return performance.now()-first;
  })();
  if(!seconds) await firstResult;
  const input=[],tabs=[],minutes=[];
  let voice;
  if (process.argv[4] && !translationOff) {
    assert(seconds && other);
    await invoke('setAudioLanguage', wa.id, 'auto');
    await invoke('setTranscription', wa.id, true);
    voice = await require('./exercise-whatsapp-voice.cjs')(page, process.argv[4], async () => {
      await invoke('show', 'service:'+other);
      await visible(false);
      await wait(200);
      await invoke('show', 'service:'+wa.id);
      await visible(true);
    });
  }
  const originalDraft = await page.executeJavaScript("document.querySelector('[contenteditable]').textContent");
  const rendererCpu = () => {
    const pid = page.getOSProcessId();
    const secondsUsed = app.getAppMetrics().find(metric => metric.pid === pid)?.cpu.cumulativeCPUUsage;
    assert(Number.isFinite(secondsUsed), 'Tempo de CPU indisponível no renderer');
    return secondsUsed * 1000;
  };
  const cpuStart = translationOff ? rendererCpu() : 0;
  for(let i=0; seconds ? await page.executeJavaScript('!!window.biraRecording') && performance.now()-first<(seconds-1)*1000 : i<40; i++) {
    const minute = Math.floor((performance.now()-first)/60000);
    if (!minutes[minute]) {
      minutes[minute] = {edits:0, returns:0};
      console.log('minute', minute+1, 'sample', i);
    }
    input.push(await page.executeJavaScript(`(async()=>{
      const el=document.querySelector('[contenteditable]');
      const start=performance.now();
      el.focus();document.execCommand('insertText',false,'a');
      const feed=document.querySelector('#feed');
      if (${translationOff}) {
        for (let j=0; j<10; j++) {
          const firstRow=feed.firstElementChild;
          const next=firstRow.cloneNode(true);
          next.firstElementChild.dataset.id='false_recycled_'+${i}+'_'+j;
          firstRow.remove();
          feed.append(next);
        }
      }
      const limit=Math.max(1,feed.scrollHeight-feed.clientHeight);
      const offset=(${i}*180)%(2*limit);
      feed.scrollTop=offset<=limit?offset:2*limit-offset;
      if (${i}%10===0) {
        const row=feed.children[Math.min(feed.children.length-1,Math.ceil(feed.scrollTop/32)+1)];
        row.querySelector('.selectable-text').textContent=['The delivery is due tomorrow','La entrega llega mañana','A entrega chega amanhã'][Math.floor(${i}/10)%3]+' '+${i};
      }
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return performance.now()-start;
    })()`));
    await invoke('show',other ? 'service:'+other : 'settings');
    if(seconds) {await visible(false);await wait(200);}
    const started=performance.now();
    await invoke('show','service:'+wa.id);
    if(seconds) await visible(true);
    await page.executeJavaScript('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    tabs.push(performance.now()-started);
    minutes[minute].edits++;minutes[minute].returns++;
    if(seconds) await wait(150);
  }
  assert.equal(await page.executeJavaScript('document.querySelector("#feed").children.length'),1000);
  const rendererCpuMs = translationOff ? rendererCpu() - cpuStart : undefined;
  if (translationOff) {
    assert.equal(await page.executeJavaScript("document.querySelectorAll('[data-bira-translation]').length"), 0);
    assert(await page.executeJavaScript("!!document.querySelector('[data-bira-chat-controls]')"));
  }
  const firstTranslationMs = await firstResult;
  const draft = await page.executeJavaScript("document.querySelector('[contenteditable]').textContent");
  assert.equal(draft.length - originalDraft.length, input.length);
  let audio;
  if (seconds) {
    assert(input.length >= 5);
    const result = await recording;
    const [local, remote] = result.recordings.map(require('./audio-lab.cjs').analyze);
    console.log('Gravação medida', JSON.stringify({elapsedMs:result.elapsedMs,local,remote}));
    audio = {local, remote, elapsedMs:result.elapsedMs, packetsLost:result.packetsLost, concealedSamples:result.concealedSamples};
  }
  console.log(JSON.stringify({audio, voice, minutes, rendererCpuMs, translationOff, build:JSON.parse(fs.readFileSync(path.join(build,'dist/preload/build-id.json'),'utf8')),rows:1000,n:input.length,firstTranslationMs,
    inputP50:pct(input,.5),inputP95:pct(input,.95),tabsP50:pct(tabs,.5),tabsP95:pct(tabs,.95)}));
  if (audio) {
    for (const sample of [audio.local,audio.remote]) assert(sample.validSignal && Math.abs(sample.seconds-seconds)<1, 'Sinal ou duração fora do esperado');
    if (seconds===600) assert(minutes.length>=10 && minutes.slice(0,10).every(m=>m.edits && m.returns));
  }
}).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{clearTimeout(timeout);app.exit(process.exitCode||0)});


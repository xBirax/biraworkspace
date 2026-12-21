// The caller supplies a disposable WhatsApp fixture and synthesized 10-second WAV files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function exerciseVoice(page, folder, switchBack) {
  const results = [];
  for (const [language, expected] of [['pt-br', /manhã|reunião/i], ['en', /meeting|tomorrow/i], ['es', /mañana|reunión/i]]) {
    const wav = fs.readFileSync(path.join(folder, 'voice-' + language + '-10.wav')).toString('base64');
    const key = 'false_ptt_' + language;
    const start = performance.now();
    await page.executeJavaScript(`(() => {
      const chat = window.WPP.chat;
      chat.getMessageById = async id => ({type:'ptt',duration:10,id:{_serialized:id}});
      const bytes = Uint8Array.from(atob(${JSON.stringify(wav)}), c => c.charCodeAt(0));
      window.exerciseDownloads = 0;
      chat.downloadMedia = async () => { window.exerciseDownloads++; return new Blob([bytes], {type:'audio/wav'}); };
      const bubble = document.createElement('div');
      bubble.dataset.id = ${JSON.stringify(key)};
      bubble.innerHTML = '<span data-icon="ptt">Ouvir áudio de teste</span>';
      document.querySelector('#main header').after(bubble);
    })()`);
    assert.equal(await page.executeJavaScript('window.exerciseDownloads'), 0, 'Nada deve ser baixado antes do clique');
    await require('./click-transcribe.cjs')(page, '[data-id="' + key + '"]');
    let state;
    let edits = 0;
    do {
      state = await page.executeJavaScript(`(() => {
        const result = document.querySelector('[data-id="${key}"] [data-bira-transcript]');
        return {state:result?.dataset.state,text:result?.textContent,recording:window.biraRecording};
      })()`);
      assert(state.recording, 'a nota precisa ser transcrita durante a gravação');
      if (state.state === 'ready') break;
      if (state.state && !['manual','pending','queued'].includes(state.state)) throw Error('Transcrição: ' + state.state);
      if (performance.now() - start > 25000) throw Error('Timeout na transcrição ' + language + ' (' + (state.state || 'sem controle') + ')');
      await page.executeJavaScript("document.querySelector('[contenteditable]').focus();document.execCommand('insertText',false,'v')");
      edits++;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (state.state !== 'ready');
    assert.match(state.text, expected);
    results.push({language, ms:Math.round(performance.now()-start), edits});
    await switchBack();
  }
  return results;
};

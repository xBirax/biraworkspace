// Waits for a button ("Transcrever áudio" by default) and presses it with trusted input events (event.isTrusted).
module.exports = async function clickTranscribe(wc, scope = '', target = '[data-bira-transcript][data-state="manual"] button') {
  const selector = scope + ' ' + target;
  let rect;
  for (let i = 0; i < 100 && !rect; i++) {
    rect = await wc.executeJavaScript(`(() => {
      const r = document.querySelector(${JSON.stringify(selector.trim())})?.getBoundingClientRect();
      return r && r.width && r.height ? {x:Math.round(r.left + r.width / 2), y:Math.round(r.top + r.height / 2)} : null;
    })()`);
    if (!rect) await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!rect) throw Error('Botão "Transcrever áudio" não apareceu');
  const base = {x: rect.x, y: rect.y, button: 'left', clickCount: 1};
  wc.sendInputEvent({type: 'mouseMove', x: rect.x, y: rect.y});
  wc.sendInputEvent({type: 'mouseDown', ...base});
  wc.sendInputEvent({type: 'mouseUp', ...base});
};

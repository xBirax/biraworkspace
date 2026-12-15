/* global document, location, window, CSS */
(() => {
  if (location.origin !== 'https://web.whatsapp.com' || window !== window.top) return;
  const { ipcRenderer } = require('electron');
  const marker = 'audio,[data-icon*="ptt" i],[data-icon*="audio" i],[aria-label*="mensagem de voz" i],[aria-label*="voice message" i]';
  const selector = '[data-bira-transcript]';
  const cache = new Map();
  const entries = new WeakMap();
  const wanted = new Set(); // áudios que o usuário pediu para transcrever
  let active; // pedido em curso: {id, released}
  let enabled = false, running = false, dirty = false, version = 0, timer, observer;

  let lastScanAt = -Infinity;
  function schedule() {
    if (!enabled || timer) return;
    const delay = Math.max(16, 120 - (performance.now() - lastScanAt));
    timer = setTimeout(() => { timer = null; void scan(); }, delay);
  }

  function remember(id, result) {
    cache.set(id, result);
    if (cache.size > 150) cache.delete(cache.keys().next().value);
  }

  // O WhatsApp zera a aparência dos botões e eles não herdam a cor do texto: sem isto o
  // botão fica escuro sobre o fundo escuro.
  const BUTTON_STYLE = 'font:inherit;font-size:12px;color:inherit;background:transparent;border:1px solid currentColor;border-radius:999px;padding:1px 10px;cursor:pointer;opacity:.8';
  function button(label) {
    const element = document.createElement('button');
    element.type = 'button'; element.textContent = label; element.style.cssText = BUTTON_STYLE;
    return element;
  }
  // Áudio não tem .copyable-text: o nó vai para o contêiner da linha, que pode ocupar a
  // largura toda e ter outra cor. O recuo e a cor vêm dos textos do próprio balão (duração,
  // hora), para o bloco ficar sob o balão e legível nos dois temas.
  function place(node, bubble, host) {
    const leaves = [...bubble.querySelectorAll('span,div')].filter(el => !el.childElementCount && el.textContent.trim() && !el.closest(selector));
    if (!leaves.length) return;
    const origin = host.getBoundingClientRect();
    let left = Infinity;
    for (const leaf of leaves) { const rect = leaf.getBoundingClientRect(); if (rect.width && rect.left < left) left = rect.left; }
    const inset = Number.isFinite(left) ? Math.max(0, Math.round(left - origin.left)) : 0;
    node.style.marginInlineStart = Math.max(8, inset) + 'px';
    node.style.maxWidth = 'min(42ch, calc(100% - ' + (Math.max(8, inset) + 16) + 'px))';
    node.style.color = window.getComputedStyle(leaves[leaves.length - 1]).color;
  }

  function render(node, result) {
    node.replaceChildren();
    node.dataset.state = result.text ? 'ready' : (result.error || 'pending');
    if (result.text) {
      const heading = document.createElement('strong');
      heading.textContent = 'Transcrição';
      node.append(heading, document.createElement('br'), document.createTextNode(result.text));
    } else if (result.error === 'silent') {
      node.textContent = 'Áudio sem sinal para transcrever.';
    } else if (result.error === 'empty') {
      node.textContent = 'Nenhuma fala reconhecida neste áudio.';
    } else if (result.error === 'skip' || result.error === 'gone') {
      node.hidden = true;
    } else if (result.error === 'manual') {
      const start = button('Transcrever áudio');
      start.onclick = event => {
        event.stopPropagation();
        if (!event.isTrusted) return;
        const id = entries.get(node);
        cache.delete(id); wanted.add(id);
        // Fica visível enquanto espera a vez; o scan troca este nó pelo do pedido.
        node.replaceChildren(); node.dataset.state = 'queued'; node.textContent = 'Na fila para transcrever…';
        schedule();
      };
      node.append(start);
    } else if (result.error) {
      node.textContent = result.error === 'long' ? 'O limite por áudio é de 10 minutos ou 32 MB.' :
        (result.error === 'cancelled' ? 'Transcrição cancelada. ' : result.error === 'engine' ? 'Whisper local indisponível. ' : 'Não foi possível transcrever. ');
      if (result.error !== 'long') {
        const retry = button('Tentar novamente');
        retry.onclick = event => { event.stopPropagation(); node.remove(); schedule(); };
        node.append(retry);
      }
    } else {
      node.textContent = 'Transcrevendo áudio… ';
      const cancel = button('Cancelar');
      cancel.onclick = event => {
        event.stopPropagation();
        if (!event.isTrusted) return;
        cancel.disabled = true;
        void ipcRenderer.invoke('bira:cancel-transcription', entries.get(node)).catch(() => {});
      };
      node.append(cancel);
    }
  }

  async function scan() {
    if (running) {
      dirty = true;
      // O áudio em curso saiu da tela (outra conversa ou rolagem longa): avisa uma vez. O
      // processo principal decide entre terminar e guardar ou cancelar. Confere pelo id,
      // não pelo elemento, porque o WhatsApp pode remontar a mesma linha.
      if (active && !active.released && !document.querySelector('#main [data-id="' + CSS.escape(active.id) + '"]')) {
        active.released = true;
        void ipcRenderer.invoke('bira:release-transcription', active.id).catch(() => {});
      }
      return;
    }
    if (!enabled || document.hidden) return;
    lastScanAt = performance.now();
    running = true;
    const current = version;
    try {
      for (const bubble of observer?.rows() || []) {
        if (current !== version || !enabled || document.hidden) break;
        const rect=bubble.getBoundingClientRect();
        if (!rect.height || rect.bottom<=0 || rect.top>=window.innerHeight) continue;
        const id = bubble.dataset.id;
        const existing = bubble.querySelector(selector);
        if (existing && entries.get(existing) === id && existing.dataset.state !== 'queued') continue;
        existing?.remove();
        if (!bubble.isConnected || !bubble.querySelector(marker)) continue;
        const node = document.createElement('div');
        node.dataset.biraTranscript = '';
        node.style.cssText = 'margin:5px 8px;padding:5px 8px;border-inline-start:2px solid currentColor;font-size:13px;line-height:1.4;white-space:normal;overflow-wrap:anywhere;max-width:42ch';
        entries.set(node, id);
        const host = bubble.querySelector('.copyable-text') || bubble;
        host.append(node);
        place(node, bubble, host);
        if (cache.has(id)) { render(node, cache.get(id)); continue; }
        const manual = wanted.has(id);
        // Sem clique, o botão já aparece e o pedido só consulta o que foi transcrito nesta
        // sessão: nada é baixado nem transcrito.
        render(node, manual ? {} : { error:'manual' });
        let result;
        if (manual) active = { id, released:false };
        try { result = await ipcRenderer.invoke('bira:transcribe-voice', id, manual); }
        catch { result = { error:'unavailable' }; }
        finally { active = undefined; }
        if (current !== version) break;
        if (document.hidden) {node.remove();break;}
        if (!manual && !result.text) {
          // O botão continua na tela. Um clique dado durante a consulta não pode ser perdido.
          if (result.error === 'manual' && !wanted.has(id)) remember(id, result);
          continue;
        }
        if (result.error==='cancelled') { render(node, {error:'cancelled'}); continue; }
        if (result.error==='gone') {node.hidden=true;node.dataset.state='gone';continue;}
        // Respostas definitivas ficam guardadas para a linha não repetir o pedido ao remontar.
        if (result.text || ['silent','long','empty'].includes(result.error)) remember(id, result);
        // Uma falha passageira mantém o pedido do usuário para o "Tentar novamente".
        if (result.text || ['silent','long','empty','skip'].includes(result.error)) wanted.delete(id);
        if (bubble.isConnected && bubble.dataset.id === id) {
          render(node, result);
          // O texto pedido pelo usuário não pode ficar escondido atrás da caixa de mensagem.
          if (result.text) node.scrollIntoView({ block:'nearest' });
        }
      }
    } finally { running = false; if (dirty) { dirty = false; schedule(); } }
  }

  function toggle(value) {
    version++;
    enabled = value === true;
    observer?.close();
    clearTimeout(timer); timer = null;
    document.querySelectorAll(selector).forEach(n => n.remove());
    cache.clear(); wanted.clear();
    if (enabled && document.documentElement) {
      observer = window.biraVisibleMessages('[data-id]', schedule, ['data-id','data-icon','aria-label']);
      schedule();
    }
  }
  window.addEventListener('pagehide', () => { version++; enabled=false; observer?.close(); clearTimeout(timer); }, {once:true});
  function resumeVisible() {
    if (document.hidden) return;
    document.querySelectorAll('[data-bira-transcript][data-state="gone"]').forEach(node=>node.remove());
    schedule();
  }
  document.addEventListener('visibilitychange',resumeVisible);
  ipcRenderer.on('bira:privacy-mode',(_event,mode)=>{if(mode!=='presentation')resumeVisible();});
  ipcRenderer.on('bira:transcription-enabled', (_event, value) => toggle(value));
  async function start() {
    const initial = version;
    const value = await ipcRenderer.invoke('bira:transcription-status').catch(() => false);
    if (version === initial) toggle(value);
    else if (enabled) toggle(true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
  else void start();
})();

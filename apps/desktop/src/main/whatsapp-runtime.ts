import { readFile } from "node:fs/promises";
import type { WebFrameMain } from "electron";

/**
 * O wa-js troca a prévia de link do próprio WhatsApp (`genMinimalLinkPreview` e o
 * tempo de espera dela) por uma versão que manda CADA link digitado a servidores
 * de terceiros (uppermesh, titanchat, cloudtrix). Com o WhatsApp de 12/2026 ela
 * recebe a URL num formato novo, pede `?url=undefined` e o painel da conversa
 * fica em branco enquanto o rascunho tiver um link. O app só usa o wa-js para ler
 * a conversa ativa e baixar áudio: a prévia volta a ser a nativa do WhatsApp.
 *
 * O `return;` no começo do `onFullReady` impede os dois wraps; outros blocos do
 * wa-js também embrulham `getABPropConfigValue`, por isso a âncora é a chave
 * `link_preview_wait_time`. A busca é pelo
 * código minificado; se uma versão nova do wa-js mudar o formato,
 * `linkPreviewApiServers: []` ainda corta os servidores de terceiros e o teste de
 * `whatsapp-runtime` falha, avisando que o patch precisa ser revisto.
 */
const LINK_PREVIEW_WRAP =
  /([\w$]+\.onFullReady\(\(\)=>\{)(?=\(0,[\w$]+\.wrapModuleFunction\)\([\w$]+\.getABPropConfigValue,[^}]{0,80}"link_preview_wait_time")/g;

export function disableWaJsLinkPreview(code: string): { code: string; patched: boolean } {
  let count = 0;
  const patched = code.replace(LINK_PREVIEW_WRAP, (_match, head: string) => {
    count += 1;
    return `${head}return;`;
  });
  return count === 1 ? { code: patched, patched: true } : { code, patched: false };
}

const WPP_CONFIG =
  "window.WPPConfig={disableGoogleAnalytics:true,deviceName:false,sendStatusToDevice:false,linkPreviewApiServers:[]};";

// Share only the script load. The active chat must be read afresh on each send check.
export function createWhatsAppLoader(script: string) {
  let source: Promise<string> | undefined;
  const loading = new WeakMap<WebFrameMain, Promise<void>>();
  async function initialize(frame: WebFrameMain) {
    if (await frame.executeJavaScript("!!window.WPP?.chat?.downloadMedia")) return;
    source ??= readFile(script, "utf8")
      .then((raw) => {
        const result = disableWaJsLinkPreview(raw);
        if (!result.patched) console.warn("wa-js: prévia de link não desligada; revise disableWaJsLinkPreview");
        return result.code;
      })
      .catch((error) => {
        source = undefined;
        throw error;
      });
    const code = await source;
    await frame.executeJavaScript(
      "if (!window.WPP?.chat?.downloadMedia) {" + WPP_CONFIG + "\n" + code + "\n};void 0",
    );
  }
  return (frame: WebFrameMain): Promise<void> => {
    const previous = loading.get(frame);
    if (previous) return previous;
    const job = initialize(frame).finally(() => loading.delete(frame));
    loading.set(frame, job);
    return job;
  };
}

/** Resolve the current conversation on every call, including the final check before sending. */
export async function readActiveWhatsAppId(
  frame: WebFrameMain,
  load: (frame: WebFrameMain) => Promise<void>,
): Promise<unknown> {
  const read = "(await window.WPP.chat.getActiveChat())?.id?._serialized || null";
  const ready = "window.WPP?.isReady && typeof window.WPP?.chat?.getActiveChat === 'function'";
  const id = await frame.executeJavaScript(`(async () => ${ready} ? (${read}) : false)()`);
  if (id !== false) return id;
  await load(frame);
  return frame.executeJavaScript(`(async () => {
    for (let i=0; i<60 && !(${ready}); i++) await new Promise(resolve => setTimeout(resolve, 100));
    return ${ready} ? (${read}) : null;
  })()`);
}

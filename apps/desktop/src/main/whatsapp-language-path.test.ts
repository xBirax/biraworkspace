import type { WebFrameMain } from "electron";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { LocalWorker } from "./local-worker.js";
import { LocalTranslation } from "./local-translation.js";
import { readActiveWhatsAppId } from "./whatsapp-runtime.js";

describe("idioma no WhatsApp", () => {
  it("lê novamente a conversa em uma única execução por consulta quente", async () => {
    let id: string | null = "first";
    const WPP = {isReady:true, chat:{getActiveChat:async () => id && ({id:{_serialized:id}})}};
    const executeJavaScript = vi.fn((code: string) => vm.runInNewContext(code, {window:{WPP}}));
    const frame = {executeJavaScript} as unknown as WebFrameMain;
    const load = vi.fn(async () => { WPP.isReady = true; });
    expect(await readActiveWhatsAppId(frame, load)).toBe("first");
    id = "second";
    expect(await readActiveWhatsAppId(frame, load)).toBe("second");
    id = null;
    expect(await readActiveWhatsAppId(frame, load)).toBeNull();
    expect(executeJavaScript).toHaveBeenCalledTimes(3);
    expect(load).not.toHaveBeenCalled();
    WPP.isReady = false;
    id = "after-load";
    expect(await readActiveWhatsAppId(frame, load)).toBe("after-load");
    expect(load).toHaveBeenCalledOnce();
  });

  it("preserva avisos sem palavras e chama o motor quando há texto junto ao link", async () => {
    const request = vi.spyOn(LocalWorker.prototype, "request").mockResolvedValue('{"text":"translated"}');
    const translation = new LocalTranslation("");
    try {
      for (const text of ["👍 123", "09:30 ✅", "https://example.test/ETA 123 👍"]) {
        expect(await translation.translate(text, "pt")).toEqual({text, unchanged:true});
      }
      expect(request).not.toHaveBeenCalled();
      for (const text of ["👍 Hello", "mañana 09:30", "日本語 https://example.test"]) {
        expect(await translation.translate(text, "pt")).toEqual({text:"translated"});
      }
      expect(request).toHaveBeenCalledTimes(3);
    } finally {
      translation.close();
      request.mockRestore();
    }
  });
});

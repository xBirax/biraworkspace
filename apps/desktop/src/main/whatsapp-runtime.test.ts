import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { disableWaJsLinkPreview } from "./whatsapp-runtime.js";

// O mesmo arquivo que scripts/copy-preload.mjs copia para dist/preload.
const bundle = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../node_modules/@wppconnect/wa-js/dist/wppconnect-wa.js",
);

describe("wa-js no WhatsApp", () => {
  it("desliga a prévia de link do wa-js no pacote instalado", () => {
    const raw = fs.readFileSync(bundle, "utf8");
    const { code, patched } = disableWaJsLinkPreview(raw);
    // Falhou aqui depois de atualizar o wa-js: o formato minificado mudou e a
    // prévia de terceiros (painel da conversa em branco) voltaria.
    expect(patched).toBe(true);
    expect(code).toMatch(/onFullReady\(\(\)=>\{return;\(0,[\w$]+\.wrapModuleFunction\)\([\w$]+\.getABPropConfigValue,/);
    expect(code.length).toBe(raw.length + "return;".length);
    expect(() => new vm.Script(code)).not.toThrow();
  });

  it("não mexe em código que não tem o padrão", () => {
    const code = "a.onFullReady(()=>{doSomething()})";
    expect(disableWaJsLinkPreview(code)).toEqual({ code, patched: false });
  });
});

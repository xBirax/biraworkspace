import { expect, it } from "vitest";
import { VoiceTranscriptCache } from "./voice-transcript-cache.js";

it("guarda e devolve o texto pela chave completa", () => {
  const cache = new VoiceTranscriptCache();
  expect(cache.get("whatsapp", "pt", "m1")).toBeUndefined();
  cache.set("whatsapp", "pt", "m1", "olá");
  expect(cache.get("whatsapp", "pt", "m1")).toBe("olá");
  expect(cache.get("whatsapp", "pt", "m2")).toBeUndefined();
});

it("separa por serviço e por idioma", () => {
  const cache = new VoiceTranscriptCache();
  cache.set("whatsapp", "pt", "m1", "um");
  cache.set("whatsapp", "es", "m1", "dos");
  cache.set("outro", "pt", "m1", "tres");
  expect(cache.get("whatsapp", "pt", "m1")).toBe("um");
  expect(cache.get("whatsapp", "es", "m1")).toBe("dos");
  expect(cache.get("outro", "pt", "m1")).toBe("tres");
  expect(cache.get("outro", "es", "m1")).toBeUndefined();
});

it("descarta o menos recentemente lido ao passar do limite", () => {
  const cache = new VoiceTranscriptCache(2);
  cache.set("s", "pt", "a", "A");
  cache.set("s", "pt", "b", "B");
  expect(cache.get("s", "pt", "a")).toBe("A");
  cache.set("s", "pt", "c", "C");
  expect(cache.get("s", "pt", "b")).toBeUndefined();
  expect(cache.get("s", "pt", "a")).toBe("A");
  expect(cache.get("s", "pt", "c")).toBe("C");
});

it("não guarda texto vazio nem acima do tamanho máximo", () => {
  const cache = new VoiceTranscriptCache(10, 5);
  cache.set("s", "pt", "vazio", "");
  cache.set("s", "pt", "grande", "123456");
  cache.set("s", "pt", "limite", "12345");
  expect(cache.get("s", "pt", "vazio")).toBeUndefined();
  expect(cache.get("s", "pt", "grande")).toBeUndefined();
  expect(cache.get("s", "pt", "limite")).toBe("12345");
});

it("clearService remove só o serviço indicado", () => {
  const cache = new VoiceTranscriptCache();
  cache.set("a", "pt", "m", "A");
  cache.set("a", "es", "m", "A2");
  cache.set("ab", "pt", "m", "AB");
  cache.set("b", "pt", "m", "B");
  cache.clearService("a");
  expect(cache.get("a", "pt", "m")).toBeUndefined();
  expect(cache.get("a", "es", "m")).toBeUndefined();
  expect(cache.get("ab", "pt", "m")).toBe("AB");
  expect(cache.get("b", "pt", "m")).toBe("B");
});

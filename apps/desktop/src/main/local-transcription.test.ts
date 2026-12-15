import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Fs from "node:fs";
import type * as Transcription from "./local-transcription.js";

// Respostas do worker residente e dos dois whisper-cli (GPU e CPU), na ordem das chamadas.
const resident: (string | Error)[] = [];
const cli = { gpu: [] as (string | number)[], cpu: [] as (string | number)[] };
const calls: string[] = [];

vi.mock("./local-worker.js", () => ({
  LocalWorker: class {
    request() {
      calls.push("resident");
      const reply = resident.shift() ?? "";
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
    }
    close() { calls.push("resident-closed"); }
  },
}));
vi.mock("node:child_process", () => ({
  spawn: (binary: string) => {
    const engine = binary.includes("whisper-cuda") ? "gpu" : "cpu";
    calls.push(engine);
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), pid: undefined });
    const reply = cli[engine].shift() ?? "";
    setImmediate(() => {
      if (typeof reply === "string") { child.stdout.emit("data", Buffer.from(reply)); child.emit("close", 0); }
      else child.emit("close", reply);
    });
    return child;
  },
}));
vi.mock("node:fs", async (original) => {
  const real = await original<typeof Fs & { default: typeof Fs }>();
  return { ...real, default: { ...real.default, existsSync: () => true } };
});

const pcm = Buffer.alloc(3200);
const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
let root = "";
let transcribe: typeof Transcription;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "bira-whisper-test-"));
  vi.stubEnv("LOCALAPPDATA", root);
  vi.stubEnv("BIRA_WHISPER_CLI", "");
  vi.stubEnv("BIRA_WHISPER_MODEL", "");
  Object.defineProperty(process, "platform", { value: "win32" });
  vi.useFakeTimers({ toFake: ["Date"] });
  resident.length = cli.gpu.length = cli.cpu.length = calls.length = 0;
  vi.resetModules();
  transcribe = await import("./local-transcription.js");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  Object.defineProperty(process, "platform", platform);
  fs.rmSync(root, { recursive: true, force: true });
});

const run = () => transcribe.transcribePcm(pcm, new AbortController().signal);

describe("transcribePcm", () => {
  it("usa só o worker residente quando ele devolve texto", async () => {
    resident.push("  olá  ");
    expect(await run()).toBe("olá");
    expect(calls).toEqual(["resident"]);
  });

  it("áudio sem fala devolve vazio e não troca de motor", async () => {
    resident.push("", "bom dia");
    cli.gpu.push("");
    expect(await run()).toBe("");
    expect(await run()).toBe("bom dia");
    expect(calls).toEqual(["resident", "gpu", "resident"]);
  });

  it("deixa o residente de lado quando o CLI acha fala onde ele devolveu vazio", async () => {
    resident.push("");
    cli.gpu.push("texto do cli", "segundo");
    expect(await run()).toBe("texto do cli");
    expect(await run()).toBe("segundo");
    expect(calls).toEqual(["resident", "gpu", "resident-closed", "gpu"]);
  });

  it("cai para a CPU quando a GPU falha e volta a tentar depois do prazo", async () => {
    resident.push(Error("motor interrompido"), "de volta");
    cli.gpu.push(1);
    cli.cpu.push("pela cpu", "ainda cpu");
    expect(await run()).toBe("pela cpu");
    expect(await run()).toBe("ainda cpu");
    expect(calls).toEqual(["resident", "gpu", "cpu", "cpu"]);
    vi.setSystemTime(Date.now() + transcribe.ENGINE_RETRY_MS + 1);
    expect(await run()).toBe("de volta");
    expect(calls.at(-1)).toBe("resident");
  });

  it("rejeita quando todos os motores falham", async () => {
    resident.push(Error("motor interrompido"));
    cli.gpu.push(1);
    cli.cpu.push(1);
    await expect(run()).rejects.toThrow("Whisper falhou");
  });
});

import { LocalWorker } from "./local-worker.js";
import { spawn } from "node:child_process";
import { constants, setPriority } from "node:os";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export function localWhisper() {
  const local = (process.platform === "win32" ? process.env["LOCALAPPDATA"] : process.env["XDG_DATA_HOME"]) || path.join(os.homedir(), ".local", "share");
  const binary = process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
  const roots = ["BiraWorkspace", "BiraFlow"].map((name) => path.join(local, name));
  const override = process.env["BIRA_WHISPER_CLI"];
  const cpu = roots.map((dir) => path.join(dir, "whisper", binary)).find(fs.existsSync);
  const gpu = path.join(local, "BiraWorkspace", "whisper-cuda", "Release", binary);
  const cli = override && fs.existsSync(override) ? override :
    process.platform === "win32" && fs.existsSync(gpu) ? gpu : cpu;
  const model = [
    process.env["BIRA_WHISPER_MODEL"],
    ...roots.map((dir) => path.join(dir, "models", "ggml-small.bin")),
  ].find((file): file is string => !!file && fs.existsSync(file));
  return cli && model ? { cli, model, fallback: cli === gpu && !override ? cpu : undefined } : undefined;
}

/** Depois de uma falha, o motor fica de lado por este tempo e então é tentado de novo. */
export const ENGINE_RETRY_MS = 5 * 60_000;
// Uma falha não vale pela sessão inteira: a GPU pode ter ficado sem memória só por um momento,
// e a alternativa (CPU, com o modelo recarregado a cada áudio) é muito mais cara.
const failedUntil = new Map<string, number>();
const failed = (engine: "gpu" | "resident", key: string) => (failedUntil.get(engine + "|" + key) ?? 0) > Date.now();
const fail = (engine: "gpu" | "resident", key: string) => failedUntil.set(engine + "|" + key, Date.now() + ENGINE_RETRY_MS);
const voiceTemp = path.join((process.platform === "win32" ? process.env["LOCALAPPDATA"] : process.env["XDG_DATA_HOME"]) || path.join(os.homedir(),".local","share"),"BiraWorkspace","voice-temp");
export async function cleanVoiceTemp() {
  await fs.promises.mkdir(voiceTemp,{recursive:true,mode:0o700});
  for (const item of await fs.promises.readdir(voiceTemp,{withFileTypes:true})) {
    const match=/^job-(\d+)-[a-zA-Z0-9]{6}$/.exec(item.name);
    if (!match || !item.isDirectory()) continue;
    try { process.kill(Number(match[1]),0); continue; }
    catch (error) { if ((error as NodeJS.ErrnoException).code!=="ESRCH") continue; }
    const dir=path.join(voiceTemp,item.name);
    await fs.promises.unlink(path.join(dir,"voice.wav")).catch(()=>undefined);
    await fs.promises.rmdir(dir).catch(()=>undefined);
  }
}
let resident: { binary:string; model:string; worker:LocalWorker } | undefined;

export function closeLocalTranscription() {
  resident?.worker.close();
  resident = undefined;
}

/** Texto reconhecido, ou "" quando o Whisper rodou bem e não encontrou fala. Falha do motor rejeita. */
export async function transcribePcm(pcm: Buffer, signal: AbortSignal, language:"pt"|"en"|"es"|"auto"="pt"): Promise<string> {
  const engine = localWhisper();
  if (!engine) throw Error("Whisper indisponível");
  if (!pcm.length || pcm.length % 2 || pcm.length > 16000 * 2 * 600)
    throw Error("Duração inválida");
  signal.throwIfAborted();
  const key=engine.cli+"|"+engine.model;
  let residentEmpty = false;
  const dir=path.dirname(engine.cli);
  const version2=path.join(dir,"bira-whisper-worker-v2.exe");
  const modern=fs.existsSync(version2);
  const binary=modern ? version2 : path.join(dir,"bira-whisper-worker.exe");
  if (process.platform === "win32" && !process.env["BIRA_WHISPER_CLI"] && (modern || language==="pt") && !failed("resident",key) && !failed("gpu",key) && fs.existsSync(binary)) {
    if (!resident || resident.binary !== binary || resident.model !== engine.model) {
      closeLocalTranscription();
      resident = {binary, model:engine.model, worker:new LocalWorker(() => ({
        executable:binary, args:[engine.model], cwd:path.dirname(binary),
      }),600000)};
    }
    const size = Buffer.alloc(4);
    size.writeUInt32LE(pcm.length + ["pt","en","es","auto"].indexOf(language)*0x10000000);
    try {
      const text = (await resident.worker.request([size, pcm],signal)).trim();
      if (text) return text;
      // O residente responde vazio tanto para áudio sem fala quanto para erro do whisper_full.
      // O CLI desempata abaixo: o código de saída dele separa os dois casos.
      residentEmpty = true;
    } catch { signal.throwIfAborted(); fail("resident",key); }
  }
  const wav = Buffer.alloc(44);
  wav.write("RIFF");
  wav.writeUInt32LE(36 + pcm.length, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(pcm.length, 40);
  await fs.promises.mkdir(voiceTemp,{recursive:true,mode:0o700});
  const directory = await fs.promises.mkdtemp(path.join(voiceTemp, `job-${process.pid}-`));
  const file = path.join(directory, "voice.wav");
  try {
    await fs.promises.writeFile(file, [wav, pcm], { mode: 0o600 });
    signal.throwIfAborted();
    const recognize = (binary: string) => new Promise<string>((resolve, reject) => {
      const child = spawn(
        binary,
        ["-m", engine.model, "-l", language, "-nt", "-np", "-t", "4", "-f", file],
        {
          stdio: ["ignore", "pipe", "ignore"],
          windowsHide: true,
          signal,
          timeout: 600000,
        },
      );
      // Como o worker residente: a inferência não disputa CPU com o áudio e os renderers.
      if (child.pid && process.platform === "win32") {
        try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); }
        catch { /* O processo já saiu; o close abaixo trata. */ }
      }
      const chunks: Buffer[] = [];
      child.on("error", reject);
      child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
      child.on("close", (code) => {
        // Saída 0 sem texto é áudio sem fala, não falha: não justifica trocar de motor.
        if (code === 0) resolve(Buffer.concat(chunks).toString("utf8").trim().replace(/\s+/g, " "));
        else reject(Error("Whisper falhou"));
      });
    });
    if (failed("gpu",key) && engine.fallback) return await recognize(engine.fallback);
    try {
      const text = await recognize(engine.cli);
      // O CLI achou fala onde o residente devolveu vazio: o defeito é do residente.
      if (text && residentEmpty) { fail("resident",key); closeLocalTranscription(); }
      return text;
    } catch (error) {
      signal.throwIfAborted();
      if (!engine.fallback) throw error;
      fail("gpu",key);
      return await recognize(engine.fallback);
    }
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true, maxRetries: 3 });
  }
}

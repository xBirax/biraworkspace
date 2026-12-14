import { constants, setPriority } from "node:os";
import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { createInterface } from "node:readline";

type Child = ChildProcessByStdio<Writable, Readable, null>;
type WorkerInput = string | Buffer | readonly Buffer[];
type Command = { executable:string; args:string[]; cwd?:string };

// One reply per request. Reuse the loaded model while active, then release its memory.
export class LocalWorker {
  private child: Child | undefined;
  private pending: ((line?:string) => void) | undefined;
  private queue: {priority:boolean; run:()=>Promise<void>; cancel:()=>void}[] = [];
  private processing=false;
  private idle: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(private command: () => Command, private timeout: number) {}

  request(input: WorkerInput, signal?: AbortSignal, priority=false, relevant=()=>true):Promise<string> {
    return new Promise((resolve,reject)=>{
      if (this.closed || signal?.aborted || !relevant()) {
        reject(Error("Pedido expirado"));
        return;
      }
      // Leave room for a user action even when automatic translations fill the queue.
      if (this.queue.length >= (priority ? 32 : 28)) {
        reject(Error("Fila do motor local cheia"));
        return;
      }
      const cancel = () => {
        const index = this.queue.indexOf(job);
        if (index >= 0) this.queue.splice(index, 1);
        signal?.removeEventListener("abort", cancel);
        reject(Error("Pedido cancelado"));
      };
      const run = async () => {
        signal?.removeEventListener("abort", cancel);
        try {
          if (!relevant()) throw Error("Pedido expirado");
          resolve(await this.exchange(input,signal));
        } catch(error) {reject(error);}
      };
      const job = {priority, run, cancel};
      const index = priority ? this.queue.findIndex(item => !item.priority) : -1;
      this.queue.splice(index < 0 ? this.queue.length : index, 0, job);
      signal?.addEventListener("abort", cancel, {once:true});
      if (!this.processing) void this.drain();
    });
  }

  private async drain() {
    this.processing=true;
    try {
      let job;
      while ((job=this.queue.shift())) await job.run();
    } finally {this.processing=false;}
  }

  private exchange(input: WorkerInput, signal?: AbortSignal): Promise<string> {
    if (this.closed) throw Error("Motor encerrado");
    signal?.throwIfAborted();
    clearTimeout(this.idle);
    if (!this.child) {
      const {executable,args,cwd} = this.command();
      const child = spawn(executable, args, {cwd, windowsHide:true, stdio:["pipe","pipe","ignore"]});
      // Leave audio capture and the interactive renderers ahead of local inference under load.
      if (child.pid && process.platform === "win32") {
        try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); }
        catch { /* A child that has already exited is handled below. */ }
      }
      this.child = child;
      const exited = () => {
        if (this.child !== child) return;
        this.child = undefined;
        this.pending?.();
      };
      child.on("error", exited);
      child.on("exit", exited);
      child.stdin.on("error", () => { if (this.child === child) this.stop(); });
      createInterface({input:child.stdout}).on("line", line => {
        if (this.child === child) this.pending?.(line);
      });
    }
    const child = this.child;
    return new Promise((resolve,reject) => {
      const abort = () => this.stop();
      const timeout = setTimeout(abort, this.timeout);
      this.pending = line => {
        this.pending = undefined;
        clearTimeout(timeout);
        signal?.removeEventListener("abort",abort);
        if (line === undefined) reject(Error("Motor local interrompido"));
        else {
          this.idle = setTimeout(() => this.stop(), 120000);
          this.idle.unref();
          resolve(line);
        }
      };
      signal?.addEventListener("abort",abort,{once:true});
      // One exchange owns stdin until its reply. Keep the PCM header and samples in order.
      if (typeof input === "string" || Buffer.isBuffer(input)) child.stdin.write(input);
      else for (const part of input) child.stdin.write(part);
    });
  }

  private stop() {
    clearTimeout(this.idle);
    const child = this.child;
    this.child = undefined;
    child?.kill();
    this.pending?.();
  }

  close() {
    this.closed = true;
    for (const job of this.queue.splice(0)) job.cancel();
    this.stop();
  }
}

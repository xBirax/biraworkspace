import {createHash} from "node:crypto";
import {expect, it} from "vitest";
import {LocalWorker} from "./local-worker.js";

it("mantém cabeçalho, áudio e próximo pedido íntegros sob pressão no pipe", async () => {
  const receiver = `
    const {createHash} = require('node:crypto');
    let pending = Buffer.alloc(0);
    process.stdin.on('data', part => {
      pending = Buffer.concat([pending, part]);
      while (pending.length >= 4) {
        const bytes = pending.readUInt32LE(0);
        if (pending.length < bytes + 4) return;
        console.log(createHash('sha256').update(pending.subarray(4, bytes + 4)).digest('hex'));
        pending = pending.subarray(bytes + 4);
      }
    });
  `;
  const worker = new LocalWorker(() => ({executable:process.execPath, args:["-e", receiver]}), 10000);
  try {
    const payloads = [Buffer.alloc(512 * 1024, 37), Buffer.from([0, 255, 0])];
    const results = await Promise.all(payloads.map(samples => {
      const header = Buffer.alloc(4);
      header.writeUInt32LE(samples.length);
      return worker.request([header, samples]);
    }));
    expect(results).toEqual(payloads.map(samples => createHash("sha256").update(samples).digest("hex")));
  } finally {
    worker.close();
  }
});

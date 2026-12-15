import fs from "node:fs";
import vm from "node:vm";
import { expect, it } from "vitest";

const preload = fs.readFileSync(new URL("../preload/capture-activity.cjs", import.meta.url), "utf8");

it("mantém a sessão protegida até a última entrega do gravador, mesmo após parar a faixa", async () => {
  class Track extends EventTarget {
    readyState = "live";
    stop() { this.readyState = "ended"; }
    clone() { return new Track(); }
  }
  class Stream {
    tracks = [new Track()];
    getTracks() { return this.tracks; }
    clone() { return new Stream(); }
  }
  class Recorder extends EventTarget {
    state = "inactive";
    constructor(readonly stream: Stream) { super(); }
    start() { this.state = "recording"; }
  }
  const window = Object.assign(new EventTarget(), {MediaRecorder: Recorder, crypto, top: undefined as unknown});
  window.top = window;
  const navigator = {mediaDevices:{getUserMedia:async () => new Stream()}};
  const states: string[] = [];
  let tick: (() => void) | undefined;
  vm.runInNewContext(preload, {
    window, navigator, location:{hostname:"web.whatsapp.com"}, MediaStreamTrack:Track, MediaStream:Stream, Event,
    setInterval: (fn: () => void) => { tick=fn; return 1; }, clearInterval:() => {},
    require:() => ({
      contextBridge:{executeInMainWorld:({func,args}: {func:(...a: string[])=>void;args:string[]}) => func(...args)},
      ipcRenderer:{send:(_name: string,state: string) => states.push(state)},
    }),
  });
  const stream = await navigator.mediaDevices.getUserMedia();
  const recorder = new Recorder(stream);
  recorder.start();
  stream.getTracks()[0]!.stop();
  tick?.();
  expect(states).toEqual(["idle","active"]);
  recorder.state = "inactive";
  recorder.dispatchEvent(new Event("dataavailable"));
  expect(states.at(-1)).toBe("active");
  recorder.dispatchEvent(new Event("stop"));
  expect(states).toEqual(["idle","active","idle"]);
  const restarted = await navigator.mediaDevices.getUserMedia();
  const twoNotes = new Recorder(restarted);
  twoNotes.start();
  twoNotes.state = "inactive";
  twoNotes.start();
  twoNotes.state = "inactive";
  restarted.getTracks()[0]!.stop();
  twoNotes.dispatchEvent(new Event("stop"));
  expect(states.at(-1)).toBe("active");
  twoNotes.dispatchEvent(new Event("dataavailable"));
  twoNotes.dispatchEvent(new Event("stop"));
  expect(states.at(-1)).toBe("idle");
  const next = await navigator.mediaDevices.getUserMedia();
  next.getTracks()[0]!.stop();
  expect(states.slice(-2)).toEqual(["active","idle"]);
});

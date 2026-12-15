/* global window, MediaStreamTrack, MediaStream, location */
// Only capture activity crosses the isolated-world boundary. Never sample the stream.
(() => {
  if (window !== window.top || !['web.whatsapp.com','meet.google.com','teams.microsoft.com','teams.live.com','teams.cloud.microsoft'].includes(location.hostname)) return;
  const { contextBridge, ipcRenderer } = require('electron');
  const channel = 'bira:capture-state';
  const prefix = 'bira-capture-' + window.crypto.randomUUID();
  for (const state of ['active','idle']) {
    window.addEventListener(prefix + state, () => ipcRenderer.send(channel, state));
  }
  try {
    contextBridge.executeInMainWorld({ args:[prefix], func:(prefix) => {
      const devices = navigator.mediaDevices;
      const tracks = new Set();
      const known = new WeakSet();
      const pendingStops = new WeakMap();
      let drainingCaptures = 0;
      let requests = 0, active, timer;
      const update = () => {
        for (const ref of tracks) if (ref.deref()?.readyState !== 'live') tracks.delete(ref);
        const next = requests > 0 || tracks.size > 0 || drainingCaptures > 0;
        if (next !== active) {
          active = next;
          window.dispatchEvent(new Event(prefix + (next ? 'active' : 'idle')));
        }
        if (tracks.size && !timer) timer = setInterval(update, 500);
        if (!tracks.size && timer) {clearInterval(timer); timer = undefined;}
      };
      const watch = track => {
        if (track.readyState === 'live' && !known.has(track)) {
          tracks.add(new WeakRef(track));
          known.add(track);
          track.addEventListener('ended', update, {once:true});
        }
      };
      // A recorder can still be delivering its last Opus chunk after all tracks stop.
      const recorderPrototype = window.MediaRecorder?.prototype;
      if (recorderPrototype) {
        const start = recorderPrototype.start;
        recorderPrototype.start = function(...args) {
          const result = Reflect.apply(start, this, args);
          const captured = this.stream.getTracks().some(track => known.has(track));
          let queue = pendingStops.get(this);
          if (!queue) {
            queue = [];
            pendingStops.set(this, queue);
            const drained = () => {
              // Chromium queues a stop event for each completed recording, even after a restart.
              if (queue.shift()) drainingCaptures--;
              if (!queue.length) {
                pendingStops.delete(this);
                this.removeEventListener('stop', drained, true);
              }
              update();
            };
            this.addEventListener('stop', drained, true);
          }
          queue.push(captured);
          if (captured) { drainingCaptures++; update(); }
          return result;
        };
      }
      const stopTrack = MediaStreamTrack.prototype.stop;
      MediaStreamTrack.prototype.stop = function(...args) {
        const result = Reflect.apply(stopTrack, this, args);
        if (known.has(this)) update();
        return result;
      };
      const cloneTrack = MediaStreamTrack.prototype.clone;
      MediaStreamTrack.prototype.clone = function(...args) {
        const copy = Reflect.apply(cloneTrack, this, args);
        if (known.has(this)) watch(copy);
        return copy;
      };
      const cloneStream = MediaStream.prototype.clone;
      MediaStream.prototype.clone = function(...args) {
        const copy = Reflect.apply(cloneStream, this, args);
        if (this.getTracks().some(track => known.has(track))) copy.getTracks().forEach(watch);
        return copy;
      };
      for (const name of ['getUserMedia','getDisplayMedia']) {
        const original = devices[name];
        if (typeof original !== 'function') continue;
        devices[name] = async function(...args) {
          requests++; update();
          try {
            const stream = await Reflect.apply(original,this,args);
            stream.getTracks().forEach(watch);
            return stream;
          } finally { requests--; update(); }
        };
      }
      update();
    }});
  } catch { ipcRenderer.send(channel, 'unknown'); }
})();

/* global RTCPeerConnection, AudioContext, document, MediaRecorder, window */
// Executed in the synthetic sender page. Only timings and sample counts leave the page.
async function measureMedia(seconds) {
  const stream = await navigator.mediaDevices.getUserMedia({audio:{
    echoCancellation:false,noiseSuppression:false,autoGainControl:false
  }});
  const sender = new RTCPeerConnection({iceServers:[]});
  const receiver = new RTCPeerConnection({iceServers:[]});
  const remoteStream = new Promise(resolve=>receiver.ontrack = e=>resolve(e.streams[0]));
  async function description(pc,desc) {
    await pc.setLocalDescription(desc);
    if(pc.iceGatheringState!=='complete') await new Promise(resolve=>{
      pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')resolve()};
    });
    return pc.localDescription;
  }
  const audio = new AudioContext();
  try {
    sender.addTrack(stream.getAudioTracks()[0],stream);
    await receiver.setRemoteDescription(await description(sender,await sender.createOffer()));
    await sender.setRemoteDescription(await description(receiver,await receiver.createAnswer()));
    const remote = await remoteStream;
    const player = document.createElement('audio');
    player.srcObject=remote;player.muted=true;
    document.body.append(player);await player.play();
    const record = input => {
      const rec = new MediaRecorder(input,{mimeType:'audio/webm;codecs=opus'});
      const chunks=[];
      rec.ondataavailable=e=>chunks.push(e.data);
      const blob = new Promise((resolve,reject)=>{
        rec.onstop=()=>resolve(new Blob(chunks,{type:rec.mimeType}));
        rec.onerror=e=>reject(e.error);
      });
      rec.start();
      return async()=>{rec.stop();return blob};
    };
    await audio.resume();
    const endLocal=record(stream),endRemote=record(remote);
    window.biraRecording=true;
    const started=performance.now();
    await new Promise(resolve=>setTimeout(resolve,seconds*1000));
    const elapsedMs=performance.now()-started;
    const samples=await Promise.all([endLocal(),endRemote()]);
    const recordings=await Promise.all(samples.map(async blob=>{
      const bytes=new Uint8Array(await blob.arrayBuffer());
      const chunks=[];
      for(let i=0;i<bytes.length;i+=8192) chunks.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
      return btoa(chunks.join(''));
    }));
    const stats=[...(await receiver.getStats()).values()].find(s=>s.type==='inbound-rtp'&&s.kind==='audio');
    return {elapsedMs,recordings,packetsLost:stats?.packetsLost,concealedSamples:stats?.concealedSamples};
  } finally {
    window.biraRecording=false;
    stream.getTracks().forEach(t=>t.stop());sender.close();receiver.close();await audio.close();
  }
}
module.exports=measureMedia;


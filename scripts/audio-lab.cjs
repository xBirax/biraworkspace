const fs=require('node:fs');
function tone(file) {
const rate=48000, samples=rate*5, wav=Buffer.alloc(44+samples*2);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);
wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(samples*2,40);
for(let i=0;i<samples;i++) wav.writeInt16LE(Math.round(8000*Math.sin(i*2*Math.PI*440/rate)),44+i*2);
fs.writeFileSync(file,wav);
}
    function analyze(data) {
      const encoded=Buffer.from(data,'base64');
      const {spawnSync}=require('node:child_process');
      const decoded=spawnSync('ffmpeg',['-v','error','-i','pipe:0','-ac','1','-ar','16000','-f','s16le','pipe:1'],{input:encoded,maxBuffer:64*1024*1024,windowsHide:true});
      if(decoded.status!==0) throw Error('Decodificação ('+encoded.length+' bytes): '+decoded.stderr);
      const pcm=decoded.stdout,step=80;
      let silent=0,gaps=0,maxGapMs=0,voiced=0,blocks=0;
      for(let i=8000;i+step*2<pcm.length-8000;i+=step*2) {
        let power=0;
        for(let j=0;j<step;j++)power+=(pcm.readInt16LE(i+j*2)/32768)**2;
        blocks++;
        if(power/step<0.0001){silent++;if(silent===4)gaps++;maxGapMs=Math.max(maxGapMs,silent*5);}
        else {voiced++;silent=0;}
      }
      return {seconds:pcm.length/32000,encodedBytes:encoded.length,validSignal:voiced/blocks>.9,gaps20ms:gaps,maxGapMs};
    }

module.exports={tone,analyze};

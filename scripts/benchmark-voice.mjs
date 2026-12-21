import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {transcribePcm, closeLocalTranscription} from '../apps/desktop/dist/main/local-transcription.js';
const root=process.argv[2];
const words=s=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\d]+/gu)||[];
function wer(a,b) {
  const first=words(a), second=words(b);
  let row=Array.from({length:second.length+1},(_,i)=>i);
  for(const token of first) {
    const next=[row[0]+1];
    for(let j=0;j<second.length;j++) next.push(Math.min(next[j]+1,row[j+1]+1,row[j]+(token!==second[j]?1:0)));
    row=next;
  }
  return row.at(-1)/first.length;
}
try {
  for(const lang of ['pt-br','en','es']) for(const secs of [10,30,120]) {
    const base=path.join(root,'voice-'+lang+'-'+secs);
    const pcm=fs.readFileSync(base+'.pcm'), reference=fs.readFileSync(base+'.txt','utf8');
    for(const mode of [lang==='pt-br'?'pt':lang,'auto']) {
      const started=performance.now();
      const text=await transcribePcm(pcm,new AbortController().signal,mode);
      console.log(JSON.stringify({lang,secs,mode,ms:Math.round(performance.now()-started),wer:wer(reference,text)}));
    }
  }
} finally {closeLocalTranscription();}


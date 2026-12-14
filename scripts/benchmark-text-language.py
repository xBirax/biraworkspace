"""Evaluate PT/EN/ES detection separately from model loading and translation."""
import io
import json
import runpy
import statistics
import sys
import time
from pathlib import Path

worker = Path(sys.argv[1]) / "apps/desktop/src/main/translate-worker.py"
sys.stdin = io.StringIO("")
start = time.perf_counter()
namespace = runpy.run_path(str(worker))
samples = [
  ("The parcel should arrive tomorrow morning","en"),("How much does this service cost?","en"),("I will send the documents by email","en"),
  ("El paquete llegará mañana por la mañana","es"),("¿Me puedes enviar los detalles por correo?","es"),("Muchas gracias","es"),
  ("Vamos marcar uma reunião amanhã",None),("Manda o orçamento por favor",None),("Estou esperando a entrega",None),
  ("ok",None),("123",None),("👍",None)]
classify=namespace["incoming_language"]
classify(samples[0][0])
first=(time.perf_counter()-start)*1000
timings=[];errors=[]
for _ in range(20):
 for text, expected in samples:
  start=time.perf_counter()
  actual=classify(text)
  timings.append((time.perf_counter()-start)*1000)
  if actual!=expected and (expected,actual) not in errors: errors.append((expected,actual))
print(json.dumps(dict(samples=len(samples),repetitions=20,coldMs=first,p50Ms=statistics.median(timings),p95Ms=sorted(timings)[int(.95*len(timings))-1],correct=sum(classify(s)==v for s,v in samples),confusions=errors)))


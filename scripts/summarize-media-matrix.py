"""Collect measured outcomes without treating absent or partial runs as successes."""
import json
from pathlib import Path
import re
import sys

base = Path(sys.argv[1])
folder = base / 'matriz-audio-Windows-600'
rows = []
issues = []
for file in sorted(folder.glob('*.log')):
    try:
        lines = file.read_text(encoding='utf-8-sig', errors='replace').splitlines()
        row = next(json.loads(line) for line in lines if line.startswith('{"mode"'))
    except (ValueError, StopIteration):
        continue
    kind = file.stem.split('-')[-1]
    if kind != 'edge' and 'Electron terminou: 0 null' not in lines:
        issues.append(file.name + ': processo sem conclusão confirmada')
        continue
    if not (row['local']['validSignal'] and row['remote']['validSignal']):
        issues.append(file.name + ': sinal inválido')
        continue
    if abs(row['local']['seconds'] - 600) > 1 or abs(row['remote']['seconds'] - 600) > 1:
        issues.append(file.name + ': duração incompleta')
        continue
    if row['mode']=='language' and row.get('voiceRuns', 0)==0:
        issues.append(file.name + ': carga de voz ausente')
        continue
    rows.append(dict(round=int(file.stem.split('-')[0]),kind=kind,**row))

for row in rows:
    if row['kind'] != 'candidato': continue
    controls = [r for r in rows if r['round']==row['round'] and r['mode']==row['mode'] and r['kind']!='candidato']
    if len(controls)!=2: continue
    for end in ('local','remote'):
        if row[end]['gaps20ms']>min(c[end]['gaps20ms'] for c in controls):
            issues.append(f"Investigar diferenças em {row['mode']}, rodada {row['round']}, {end}")
soak_log=base/'estabilidade-2h.log'
soak=soak_log.read_text(encoding='utf-8-sig',errors='replace') if soak_log.exists() else ''
complete=bool(re.search(r'PASS: 7200 s, \d+ trocas',soak) and 'Electron terminou: 0 null' in soak)
out=dict(completed=len(rows),expected=27,soakComplete=complete,issues=issues,results=rows)
(base/'homologacao-audio.json').write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps({k:v for k,v in out.items() if k!='results'},ensure_ascii=False))


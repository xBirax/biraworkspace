"""Time the first real worker reply for a local Portuguese acknowledgement."""
import json
from pathlib import Path
import statistics
import subprocess
import sys
import time

root = Path(sys.argv[1])
program = Path(sys.argv[2])
values = []
for _ in range(5):
    start = time.perf_counter()
    with subprocess.Popen(
        [sys.executable, "-I", "-X", "utf8", "-u", str(program), str(root)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf8"
    ) as proc:
        proc.stdin.write(json.dumps({"text": "Combinado, não precisa enviar.", "target": "pt"}) + "\n")
        proc.stdin.flush()
        reply = json.loads(proc.stdout.readline())
        values.append((time.perf_counter() - start) * 1000)
        assert reply.get("unchanged") is True
        proc.stdin.close()
        proc.wait(timeout=10)
        assert proc.returncode == 0
print(json.dumps({"n": len(values), "timesMs":values, "medianMs":statistics.median(values)}))

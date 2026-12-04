"""Exercise the real worker initialization and classifier, without loading a translation model."""
import io
import json
import math
from pathlib import Path
import runpy
import statistics
import sys
import time

worker = Path(sys.argv[1]).resolve()
samples = {
    "es": [
        "¡Buenos días!", "Buenas tardes", "hasta luego", "hasta pronto", "por supuesto",
        "buenos dias", "¿Qué tal?", "qué tal", "muchísimas gracias", "hasta mañana",
        "buenas noches", "de acuerdo", "El pedido llegará mañana por la tarde",
        "¿Puedes confirmar la fecha de entrega?", "Te enviaré los archivos por correo",
        "Me gustaría conocer el precio del servicio",
        "Quedamos pendientes de su respuesta", "La factura estará lista el viernes",
        "¿Tienes el número de seguimiento?", "¿Cuánto cuesta el envío a otra ciudad?",
        "Gracias por avisarme", "Mi compañera se pondrá en contacto mañana",
    ],
    "es_comercial": [
        "Te mando el presupuesto mañana.", "Quedo a la espera de tu respuesta.",
        "¿Me pasas el comprobante?", "Vale, te aviso.", "Ya te envié la factura.",
        "Dale, nos vemos mañana.", "¿Hay stock para entrega inmediata?", "Listo, muchas gracias.",
        "Te lo confirmo hoy.", "Buen día, ¿cómo estás?",
    ],
    "es_variantes": ["Me pasas la factura", "Ya lo enviamos", "Me lo mandas hoy", "Te lo paso mañana"],
    "pt_or_ambiguous": [
        "Bom dia", "boa tarde", "até amanhã", "Você viu o pedido?", "muito obrigado",
        "por favor", "de nada", "ok", "Nós vemos o pedido", "de acordo", "sim", "👍", "nos vemos", "que tal",
        "O pedido está pronto para retirada", "Você recebeu a nossa proposta?",
        "A reunião ficou para sexta-feira", "Pode me passar o orçamento?", "Fico no aguardo do comprovante.",
        "Fechado, te aviso amanhã.", "Já mandei a nota fiscal.", "Beleza, até mais.", "Bom dia, tudo certo?",
        "Vale a pena, te aviso.", "Vale, eu te aviso.", "Te confirmo hoje.", "Me passa o comprovante.",
        "Já te enviei a fatura.", "Te aviso.",
    ],
    "en": ["How much does this service cost?", "Hello", "I will send the files tomorrow",
           "I have attached the invoice.", "Sounds good, thank you.", "Let me know when it ships.",
           "Please send me a quote.", "Can we reschedule the meeting?", "Got it, thanks!"],
}
old_argv, old_stdin = sys.argv, sys.stdin
start = time.perf_counter()
try:
    sys.argv, sys.stdin = [str(worker), "."], io.StringIO("")
    classify = runpy.run_path(str(worker))["incoming_language"]
finally:
    sys.argv, sys.stdin = old_argv, old_stdin
results = {}
for group, phrases in samples.items():
    expected = None if group == "pt_or_ambiguous" else group.split("_")[0]
    elapsed, wrong = [], []
    for i, phrase in enumerate(phrases):
        before = time.perf_counter()
        language = classify(phrase)
        now = time.perf_counter()
        if group == "es" and i == 0:
            cold = (now - start) * 1000
        elapsed.append((now - before) * 1000)
        if language != expected:
            wrong.append({"index": i, "actual": language})
    results[group] = {"total": len(phrases), "correct": len(phrases) - len(wrong),
                      "p50Ms": statistics.median(elapsed),
                      "p95Ms": sorted(elapsed)[math.ceil(.95*len(elapsed))-1], "errors": wrong}
print(json.dumps({"firstSpanishColdMs": cold, "groups": results}))
if any(result["errors"] for result in results.values()):
    sys.exit(1)

# Tradução e transcrição automáticas — desempenho e consumo

Data: 2026-12-14 · Build medido: `1f811a64d79736bc` · Branch: `fix/whatsapp-link-preview`

Pergunta: a tradução e a transcrição automáticas do WhatsApp estão degradando o desempenho e
aumentando o consumo?

## Resumo

- **Consumo: confirmado.** Com os dois motores locais ativos são cerca de 770 MB de RAM, 3,6 GB de
  memória reservada (commit) e 910 MB de VRAM a mais. Eles encerram após 2 min ociosos.
- **Fluidez: não confirmado no que foi possível medir.** Na página de teste, digitação e troca de aba
  ficaram iguais com a tradução ligada e desligada. O WhatsApp real e a transcrição não foram medidos.
- **Maior desperdício encontrado no código:** a transcrição automática não tem critério de disparo
  (transcreve áudios antigos, os enviados por você e arquivos de até 10 min), não tem cache
  persistente e não cancela o trabalho quando a conversa muda.
- **Maior risco latente:** um caminho de falha derruba a transcrição para CPU pelo resto da sessão,
  recarregando o modelo a cada áudio. O gatilho não foi reproduzido.

## O que foi corrigido depois da revisão

Branch `perf/whatsapp-transcricao-automatica`, build `ce38bda6aadf468e`, nada commitado.
A decisão foi tirar o automático: transcrever e traduzir mensagens recebidas só por clique.

- **Transcrição (achados 1, 2 e 3):** todo áudio visível ganha o botão "Transcrever áudio" e nada é
  baixado nem enviado ao Whisper antes do clique. O texto fica em um cache em memória no processo
  principal (300 itens, por conta e idioma; o app não grava conteúdo de mensagens em disco) e
  reaparece sem novo clique. Áudio de até 90 s que já está no Whisper termina e é guardado mesmo se
  a conversa mudar; download em curso ou áudio mais longo é cancelado.
- **Tradução de recebidas (achado 6):** o botão "Traduzir" aparece em mensagens recebidas com duas
  palavras ou mais que não pareçam português. Sem clique não há chamada ao Python.
- **Defeito antigo achado no WhatsApp real:** sem o prefixo `true_`/`false_` no `data-id`, o lado
  da mensagem era decidido pelo contêiner da linha, que ocupa a largura toda. Mensagens enviadas
  passavam por recebidas e também eram traduzidas. Agora o lado vem da posição do texto do balão.
- **Aparência:** os botões herdavam a cor padrão de botão e sumiam no tema escuro; o bloco ficava
  na margem esquerda da linha. Agora têm contorno, cor do texto do balão e ficam sob o balão.
- **Queda para CPU (achado 4):** saída vazia do Whisper passou a ser "nenhuma fala reconhecida",
  uma resposta definitiva, e não troca de motor. Só código de saída, falha de partida ou tempo
  esgotado contam como falha, e o motor que falhou volta a ser tentado depois de 5 minutos em vez
  de ficar de lado pelo resto da sessão. O `whisper-cli` roda em prioridade abaixo do normal.
  O worker residente responde vazio tanto para áudio sem fala quanto para erro interno, então um
  vazio dele é conferido uma vez com o `whisper-cli`. Coberto por `local-transcription.test.ts`.
- **Ajustes:** rótulos da tela de Privacidade ("Mostrar botão para…") e ensaios adaptados ao clique.

Verificado: build, tipos, lint, 668 testes, todos os ensaios do `Testar BiraWorkspace.ps1` contra o
pacote, e os dois botões clicados no WhatsApp real (tradução de uma mensagem em inglês e
transcrição de um áudio de 14 s). Não medido de novo: consumo e fluidez depois da mudança.

Ressalva: `verify-personal-runtime.cjs` falhou em 2 de 6 rodadas na etapa "hover revela … sem prazo
artificial" (desfoque de privacidade), que este trabalho não altera. A causa não foi confirmada; a
etapa depende da posição do mouse e as falhas ocorreram com o computador em uso.

Continuam abertos: achados 5, 7, 8 e 9, os itens de prioridade baixa e todo o modo trabalho.

## Como foi feito

Leitura delegada a quatro agentes (três Sonnet, um Haiku), cada um com hipóteses para refutar.
Cada achado abaixo traz a origem: **medido**, **conferido** (li o trecho) ou **agente** (apontado
por agente, não conferido por mim). Nenhum arquivo de código foi alterado.

## Medições

Máquina: 20 núcleos, RTX 4050 de 6 GB. Configuração real: tradução de recebidas e transcrição ligadas
nas duas contas de WhatsApp, 24 conversas com idioma de envio.

| Medição | Resultado |
|---|---|
| Tradutor só detectando idioma (mensagem em português) | 193 MB de RAM; 223 ms a frio; 9 ms por mensagem morno |
| Tradutor com inglês e espanhol carregados | 392 MB de RAM; 1,9 GB de commit |
| Primeira mensagem em inglês (carga do modelo) | 619 ms; 131 ms nas seguintes |
| Whisper small em CUDA | 377 MB de RAM; 1,7 GB de commit; cerca de 910 MB de VRAM |
| Whisper, 15 s de áudio sintético | 2,2 s a frio; 1,6 s morno |
| App inteiro parado, 20 s | cerca de 13% de um núcleo |
| Encerramento dos motores | sem processo órfão; prioridade abaixo do normal herdada pelo Python real |

Benchmark `scripts/benchmark-workspace.cjs` (perfil descartável, página de teste com 1.000 mensagens):

| Cenário | Digitação P50 / P95 | Troca de aba P50 / P95 |
|---|---|---|
| Tradução ligada (3 rodadas) | 32,6 / 32,9 ms | 29,5 / 30 a 46 ms |
| Tradução desligada (2 rodadas) | 32,8 / 32,9 ms | 30,1 / 31,5 ms |

A primeira tradução apareceu em cerca de 0,7 s em duas rodadas e em 11,6 s em uma; a causa do valor
alto não foi investigada. Limites: a página de teste é estática, não exercita a transcrição e só mede
CPU do renderer com a tradução desligada (354 a 396 ms em 40 iterações).

## Achados — modo pessoal (motores locais)

### Alto

1. **Transcrição automática sem critério de disparo** (conferido).
   Todo áudio visível é baixado, decodificado na página e enviado ao Whisper
   (`whatsapp-transcripts.cjs:59-88`). `read-voice.js:14` aceita `ptt` e `audio` e não filtra
   mensagens enviadas por você; o limite é 10 min ou 32 MB. Não há limite de idade, embora
   `bubbleSentAtMs` já exista em `wa-dom.js:395`. A extensão do modo trabalho limita a 5 min.
   Correção: só áudios recebidos e recentes; o restante por clique.
2. **Sem cache persistente de transcrição** (conferido).
   O cache é um `Map` de 150 itens na página (`whatsapp-transcripts.cjs:7,84`). Some ao recarregar e
   é zerado por `toggle()` (linha 98), chamado também ao trocar o idioma do áudio. Erros `skip` e
   `long` não são guardados e repetem a chamada a cada remontagem da linha.
   Correção: cache por id da mensagem no processo principal, com limite e validade.
3. **Trabalho descartado ao trocar de conversa** (conferido).
   O Whisper roda até o fim e o resultado vira `gone` sem ser guardado
   (`workspace-window.ts:5810-5813`); a fila da conversa nova espera. Além disso, todo cancelamento
   mata o processo do Whisper (`local-worker.ts:88,101`), e o próximo áudio paga a partida a frio.
   Isso inclui a view ficar oculta, travada ou em modo apresentação (`workspace-window.ts:615`).
   Correção: cancelar quando a mensagem sai da tela; guardar o resultado mesmo se a conversa mudou.
4. **Queda permanente para CPU após um resultado vazio** (conferido; gatilho não reproduzido).
   Texto vazio do worker residente é tratado como falha (`local-transcription.ts:66-67`). O código
   tenta o `whisper-cli` de GPU, que rejeita vazio (linhas 104-106), marca `failedGpu` (linha 114) e
   passa a usar o `whisper-cli` de CPU pelo resto da sessão: modelo recarregado a cada áudio, 4
   threads, prioridade normal. Nesta máquina o fallback de CPU existe (`BiraFlow\whisper`).
   Qualquer exceção também desliga o residente para sempre (linha 68).
   Em cinco áudios sintéticos sem fala o Whisper devolveu rótulos como "[Música]", nunca vazio;
   a frequência real do gatilho é desconhecida.
   Correção: vazio é "sem fala"; falha só por código de saída, spawn ou tempo; nova tentativa após alguns minutos.

### Médio

5. **Varredura contínua durante reprodução de áudio ou vídeo** (conferido no código; efeito não medido).
   Qualquer mutação dentro de uma linha visível dispara os dois scans (`visible-messages.cjs:38-40`),
   limitados a 6 a 8 por segundo. Cada scan lê layout de toda linha visível
   (`whatsapp-transcripts.cjs:61`) e recalcula o texto antes de consultar o que já foi visto
   (`whatsapp-translation.cjs:297-300`).
   Correção: reagir só a entrada/saída de linhas e a mudança do texto relevante.
6. **Toda mensagem recebida vai ao Python, inclusive em português** (conferido).
   O filtro só descarta links e textos sem letras (`local-translation.ts:25`). `D.looksPortuguese`
   existe em `wa-dom.js:429` e não é usado aqui. Custo medido: 193 MB de RAM para manter a detecção.
   Correção: pré-filtro de português no renderer antes do IPC.
7. **wa-js injetado sempre** (conferido; custo não medido).
   O seletor de idioma consulta a conversa ativa ao abrir qualquer chat
   (`whatsapp-translation.cjs:252`), o que injeta os 595 KB do wa-js (`whatsapp-runtime.ts:51-53,73`),
   mesmo com tradução e transcrição desligadas. Depois há uma sonda a cada 15 s (linha 499).
   Correção: carregar só com recurso ativo ou ao abrir o seletor.
8. **Observadores de DOM duplicados** (conferido).
   Dois são permanentes (`personal-privacy.cjs:77`, `whatsapp-translation.cjs:495`) e dois dependem
   dos recursos ligados (`visible-messages.cjs:42`, instanciado uma vez por recurso). O de privacidade
   trabalha mesmo no modo normal. Correção: um observador de linhas compartilhado; desligar o de
   privacidade no modo normal.
9. **Ciclo de vida dos motores** (conferido).
   Ocioso fixo de 120 s (`local-worker.ts:96`), sem política para bateria. Modelos de tradução nunca
   são descarregados; cada um soma cerca de 100 MB de RAM e 900 MB de commit. Toda carga faz uma
   tradução de sonda (`translate-worker.py:57-62`). Cada frase é traduzida em chamada separada
   (linha 328). O Whisper usa beam search (`whisper-worker.c:32`).

### Baixo

- Sem conversa aberta, todo lote de mutações agenda um scan em 16 ms (`whatsapp-translation.cjs:491-494,277`) (agente).
- O seletor `[data-id]` da transcrição também casa com citações de áudio, que geram chamada e `skip` (`whatsapp-transcripts.cjs:100`) (agente).
- Falha de spawn do Python é repetida a cada mensagem, sem espera (`local-worker.ts:65-67`) (agente).
- A regex do glossário é recompilada quando as entradas alternam (`translate-worker.py:230,347-348`) (conferido; custo não medido).
- No encerramento, a página ainda pede tradução depois que o handler foi removido (erro visto no benchmark).

## Achados — modo trabalho (tradução e transcrição pelo CRM)

Aqui o consumo é de chamadas ao servidor. O `content.js` roda no desktop só fora do modo pessoal.

1. **Polling de áudio não ingerido** (conferido). Uma chamada por segundo por até 120 s
   (`content.js:769-781`), mais até 7 consultas de andamento (linhas 784-789). O comentário indica
   que o 404 adianta a fila do servidor, então é intencional; ainda assim a fila é serial e um áudio
   preso atrasa os demais. Correção: espera crescente com teto de tentativas.
2. **Chamada de sessão a cada operação do cache** (conferido). `crm-transcript-cache.ts:30` valida
   no CRM em toda leitura e gravação, e `whoamiForWorkspace` (`index.ts:266`) não reaproveita resposta.
   É uma escolha de segurança declarada no código; uma validade curta reduziria o tráfego.
3. **Auto-transcrição repete a chamada ao reabrir a conversa** sem consultar o cache local
   (`content.js:899-905`) (agente).
4. **Tradução sem cache nem deduplicação** (`index.ts:482-486`, `content.js:805-865`) (agente).
5. **Sonda de identidade a cada rajada de mutações**, no máximo a cada 350 ms, e três varreduras
   completas das linhas por `tick` (`content.js:1540-1547`, `wa-dom.js:214,241`) (agente).

## O que está bem

- Motores encerram sozinhos, sem órfãos, e rodam em prioridade abaixo do normal.
- `LocalWorker`: listeners de cancelamento removidos, fila sempre esvazia, respostas não dessincronizam.
- PCM passa ao processo principal sem cópia extra relevante; a conversão cede a thread a cada bloco.
- Modo trabalho: auto-transcrição limitada a áudios de até 5 min, fila serial sem duplicatas, lote de
  tradução limitado a 10 e interrompido em 429, tempos-limite em todas as chamadas.

## Falta medir

- CPU e tarefas longas do renderer no WhatsApp real, durante rolagem e reprodução de áudio.
- Custo fixo do wa-js na página.
- Disputa de GPU entre o Whisper e a composição do app.
- Frequência real de resultado vazio do Whisper (achado 4).
- Nenhum script existente mede os quatro cenários (tudo desligado, só tradução, só transcrição, ambos),
  conta partidas dos motores ou registra VRAM.

## Ordem sugerida de correção

1. ~~Achados 1, 2 e 3: critério de disparo, cache e cancelamento da transcrição.~~ Feito, por clique.
2. ~~Achado 4: tratamento de resultado vazio e de falha do residente.~~ Feito.
3. ~~Achado 6: pré-filtro de português.~~ Feito, junto com o botão "Traduzir".
4. Achado 7: carregar o wa-js só no primeiro clique ou ao abrir o seletor de idioma.
5. Achados 5 e 8: varreduras e observadores, com medição antes e depois no WhatsApp real.
6. Modo trabalho, itens 1 a 3.

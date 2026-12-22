# Voz da Cortana, Fase B: microfone no HUD e transcrição

> Depois deste relatório, o OpenClaw foi removido. O adaptador agora roda dentro do motor (`motor/`), e as aprovações aparecem no próprio HUD. O microfone foi testado de novo nesse caminho, com áudio de arquivo.

22/12/2026. Resultado: no teste com microfone simulado, o HUD grava, transcreve neste computador e envia o texto na mesma conversa. Falta o teste com a voz e o microfone reais.

## Como funciona

```
microfone -> página (WAV mono, 16 kHz) -> servidor da página -> whisper.cpp -> texto
texto -> mesmo envio das mensagens digitadas -> OpenClaw -> resposta por escrito
```

O adaptador roda dentro do `npm start`, sem outra porta. Ele só transcreve: não fala com o OpenClaw nem interpreta o que foi dito.

## Arquivos

| Novo | Papel |
|---|---|
| `frontend/servidor/transcricao.ts` | Adaptador: confere o áudio, chama o whisper.cpp e devolve o texto |
| `frontend/public/captura.js`, `frontend/src/voz/gravador.ts` | Captura do microfone e montagem do WAV |
| `frontend/src/voz/usarVoz.ts` | Estados da gravação |
| `frontend/src/componentes/Voz.tsx` | Botão e faixa do microfone |
| `frontend/testes/voz.test.ts` | Testes automáticos |

Modificados: `App.tsx`, `Conversa.tsx`, `estilo.css`, `vite.config.ts`, `tsconfig.json` e `LEIA-ME.md`. Em `gateway/conversa.ts`, só a liberação do comando `/resumo_da_manha`.

## Segurança e privacidade

- O microfone só liga com o clique e é solto ao encerrar, descartar ou falhar.
- O áudio passa pela memória, sem ir para arquivo. O adaptador só recebe pedidos da própria página, com até 2 minutos.
- O whisper.cpp atende por um arquivo de soquete numa pasta só do seu usuário, sem porta de rede.
- Sem fala reconhecida, nada é enviado.
- Depois de 10 minutos sem uso, o modelo sai da memória (cerca de 490 MB). A fala seguinte demora um pouco mais.

## Testes

Navegador real com microfone simulado, Gateway separado e modelo de IA simulado, sem gastar o plano. Tudo passou:

- gravar, encerrar, transcrever, enviar e receber a resposta;
- uma pergunta e uma resposta no histórico, também depois de recarregar;
- três cliques rápidos abrem um microfone só;
- refazer, descartar e cancelar não enviam nada;
- silêncio, permissão negada e serviço fora do ar viram avisos;
- digitar continua funcionando na mesma conversa;
- largura de 390 px;
- áudio inválido, grande demais ou pedido por outro site é recusado;
- o whisper.cpp encerrado à força volta no pedido seguinte. Se cair durante um pedido, pode aparecer "Tente de novo".

Os 19 testes automáticos também passam. Uma frase de comando levou de 5 a 14 s, conforme a carga do computador, e chegou a 56 s com a memória cheia.

## Lista de palavras esperadas

O Whisper recebe "Cortana, agenda, tarefas, compromissos, GitHub, Python, TypeScript". Mesmas gravações, sempre com o detector de fala:

| | Voz real | Comandos | Com ruído | Silêncio e chiado |
|---|---|---|---|---|
| Sem a lista | 9,7% | 8,8% | 11,5% | nenhum texto |
| **Com a lista** | 9,5% | 3,5% | 10,2% | nenhum texto |

A melhora nos comandos é otimista: várias palavras da lista estão nas próprias frases de teste. O detector de fala piorou um pouco a voz real (era 7,5% na Fase A), mas sem ele o silêncio vira texto inventado.

## Limitações

- Não testado: microfone, voz e Chrome do Windows reais, Gateway real, tirar o microfone da tomada durante a gravação e a saída do modelo após 10 minutos.
- A mensagem é enviada sem revisão. Um erro de transcrição vai junto.
- Pedidos que precisam de aprovação continuam no Control UI.
- Se duas respostas seguidas forem idênticas, a segunda pode piscar por cerca de 0,2 s. Isso já acontecia com mensagens digitadas.
- O material dos testes está em `~/.local/share/cortana-voz/testes/`.

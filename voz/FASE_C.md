# Voz da Cortana, Fase C: a resposta falada

22/12/2026. Resultado: a Cortana fala a resposta final, frase por frase, com a voz gerada neste computador. Passou no teste em navegador com microfone de arquivo, Claude simulado e a rede desligada. Falta ouvir com as caixas de som e o microfone reais.

## Como funciona

```
resposta final (já escrita na tela) -> motor/fala.ts: tira a formatação e divide em frases
  -> voz/falar.py: Faber (Piper) ou Dora (Kokoro) -> áudio -> navegador
```

A página pede uma frase de cada vez e prepara a próxima enquanto toca a atual. Ela só informa qual mensagem quer ouvir; quem escolhe o texto é o motor, a partir da conversa.

- Fala só a resposta do que foi enviado daquela tela, digitado ou falado. Avisos de erro, resumo automático e outras abas ficam calados.
- **Parar a fala** cala na hora e **Ouvir de novo** recomeça. Enviar outra mensagem ou abrir o microfone também cala.
- **Voz ligada / Voz desligada**, no topo, fica lembrado no navegador.
- Bloco de código vira "O código está na tela" e link vira o nome dele. Datas, horas e valores em reais são lidos por extenso.
- Depois de uns 1.500 caracteres, diz "O restante está na tela". O texto escrito nunca muda.

## As duas vozes

Computador livre, quatro frases:

| | Faber (Piper 1.9.2) | Dora (Kokoro 1.0) |
|---|---|---|
| Voz | masculina | feminina |
| Tempo para gerar, por segundo de fala | 0,05 a 0,11 s | 0,52 a 0,64 s |
| Memória | 308 MB | 647 MB |
| Licença | voz CC0, programa GPL (roda à parte) | Apache 2.0 |

O Piper não tem voz feminina brasileira no catálogo oficial. O padrão é Dora, escolhida pelo usuário, em `VOZ`, no começo de `motor/fala.ts`; `CORTANA_FALA=faber` no serviço troca a voz.

## Arquivos

| Arquivo | Papel |
|---|---|
| `voz/falar.py` | Novo. Recebe frases e devolve áudio |
| `motor/fala.ts` | Novo. Prepara o texto, controla o programa de voz e atende `/voz/fala` |
| `frontend/src/voz/usarFala.ts` | Novo. Toca, interrompe e lembra se a voz está ligada |
| `motor/testes/fala.test.ts` | Novo. Testes automáticos |
| `motor/servidor.ts` | Liga `/voz/fala` |
| `App.tsx`, `Conversa.tsx`, `Voz.tsx`, `estilo.css` | Botão do topo, faixa da fala e situação da esfera |
| `voz/instalar.sh` | Instala também as duas vozes, cerca de 470 MB |

## Privacidade

O áudio passa só pela memória. Não há porta nova nem serviço externo: o programa de voz conversa apenas com o motor. Depois de 10 minutos sem uso, ele sai da memória.

## Testes

No navegador, com cada uma das vozes e sem nenhuma rede além do próprio computador, passaram:

- falar, transcrever, responder e ouvir, com uma mensagem só de cada lado;
- o áudio, transcrito de volta pelo Whisper, corresponde ao texto, sem código nem símbolos;
- uma frase por vez, na ordem, com até 23 ms de silêncio entre elas;
- parar, ouvir de novo e abrir o microfone durante a fala;
- voz desligada, inclusive depois de recarregar;
- segunda aba, aviso de erro e resposta só com símbolo ficam calados;
- falha na fala vira aviso e o texto continua na tela;
- largura de 390 px.

À parte: o programa de voz volta depois de ser encerrado à força, e o `instalar.sh` funcionou numa pasta vazia, exceto a parte da transcrição, que foi reaproveitada. Os testes automáticos passam.

## Limitações

- Não testado: caixas de som, microfone e Chrome do Windows reais, resposta real do Claude em voz alta e a saída do modelo após 10 minutos.
- A Dora leva alguns segundos para começar. Com o computador ocupado, pode pausar entre frases.
- Siglas e nomes em inglês saem com sotaque. O Whisper entendeu "beta" quando o Faber disse "GitHub".
- O Claude precisa de Internet; só ouvir e falar funcionam sem ela.
- Se a página for recarregada enquanto a Cortana responde, essa resposta não é falada.

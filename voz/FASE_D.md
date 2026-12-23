# Voz da Cortana, Fase D: chamar pelo nome

23/12/2026. Resultado: com a escuta ligada, dizer "Cortana, que horas são?" envia a pergunta e ela responde falando. Passou no teste em navegador com áudio de arquivo, Claude simulado e a rede desligada. Falta o teste com voz, microfone e ambiente reais.

## Como funciona

```
Escuta ligada -> microfone -> detector dentro do navegador -> "Cortana"
  -> grava até 1,1 s de silêncio -> whisper.cpp -> confere e tira o nome -> mesma conversa
```

- **Começa sempre desligada.** O botão "Escuta desligada", no topo, liga. Vale até desligar ou fechar a página.
- Enquanto o microfone está aberto, a faixa acima do campo diz "Microfone ligado" e traz **Desligar a escuta**.
- Depois do nome aparece "Pode falar". Se nada for dito em 6 s, ela volta a esperar. **Enviar já** e **Descartar** também funcionam. O limite é de 1 minuto.
- A escuta para enquanto ela pensa, fala ou o microfone é usado pelo botão. Assim, a própria voz não a chama.
- Só uma aba escuta por vez.

## Privacidade

O som do ambiente é examinado dentro do navegador e esquecido; na memória ficam só os últimos 1,6 s. Nada sai da página antes da chamada, o que foi conferido pela lista de pedidos do navegador. Depois dela, o trecho vai para o Whisper deste computador, sem virar arquivo.

A página ganhou permissão para rodar WebAssembly (`'wasm-unsafe-eval'`), necessária para o detector. Ela continua sem poder rodar scripts nem abrir conexões de fora.

## O modelo

O openWakeWord só tem modelos prontos em inglês. Este usa a base dele e um classificador próprio, treinado aqui com:

- "Cortana" em vozes sintéticas do Kokoro e do Piper, com r paulista, caipira e carioca. O Whisper ouviu cada gravação e só ficaram as que soam como o nome;
- palavras parecidas ("cortina", "cortando", "Santana", "quarta") e o nome pela metade;
- 10 horas de fala brasileira real (FLEURS, CC BY), mais de 500 horas de sons variados já convertidos pelo openWakeWord, eco e ruído.

Há duas barreiras: a nota do modelo e o Whisper, que descarta o trecho se o nome não estiver nas primeiras palavras.

## Medidas

Com vozes e gravações que não entraram no treino, nota mínima 0,5. A versão 1 ficou no ar por cerca de uma hora; a 2 acrescenta "Ei, Cortana", "Oi, Cortana" e fala emendada ao treino:

| | Versão 1 | Versão 2, em uso |
|---|---|---|
| Frases completas com o nome, 3 vozes sintéticas | 57 de 72 percebidas | **64 de 72 percebidas** |
| Frases com palavras parecidas | 0 disparos em 24 | 0 disparos em 24 |
| Fala brasileira real, lida sem parar | 2 disparos em 3,2 h | 9 disparos em 3,2 h |
| Barulhos reais de casa, rua e animais | nenhum em 2,7 h | nenhum em 2,7 h |
| Conversa, música e TV em inglês | 32 disparos em 10,7 h | 44 disparos em 10,7 h |

Esses disparos são os da primeira barreira. Na segunda, medida à parte, o Whisper descartou os 60 trechos de fala real sem o nome. Frases com "cortina" e "cortando" passavam no começo e agora são barradas por uma lista de palavras.

A versão 2 dispara mais à toa, mas esse erro custa pouco: o Whisper descarta o trecho e nada é enviado. Uma chamada perdida incomoda mais.

**Conclusão:** "Cortana" sozinha é viável, e não compensa trocar por "Ei, Cortana". As duas formas funcionam.

O detector gasta cerca de 5 ms para cada 80 ms de som.

## Arquivos

| Arquivo | Papel |
|---|---|
| `frontend/src/voz/detector.ts`, `ouvido.worker.ts` | O detector e a linha separada em que ele roda |
| `frontend/src/voz/chamado.ts` | Regras: quando chamou, quando a pergunta terminou, tirar o nome |
| `frontend/src/voz/usarEscuta.ts` | Liga, pausa, grava e entrega |
| `frontend/testes/chamado.test.ts` | Testes automáticos |
| `voz/ativacao/cortana.onnx` | O modelo treinado |
| `voz/ativacao/gerar.py`, `conferir.py`, `treinar.py` | Como ele foi feito |
| `motor/servidor.ts` | Entrega os modelos em `/voz/ativacao/` |
| `App.tsx`, `Conversa.tsx`, `Voz.tsx`, `gravador.ts`, `usarVoz.ts`, `estilo.css`, `instalar.sh` | Ligação com o que já existia |

Os modelos de base ficam fora do repositório, baixados por `voz/instalar.sh`. O openWakeWord publica os modelos prontos dele para uso não comercial (CC BY-NC-SA).

## Limitações

- O teste de acerto usa só vozes sintéticas. Ninguém real disse "Cortana" ainda.
- Com a aba fechada, ela não ouve. É preciso ligar a escuta a cada abertura da página.
- Em outro aparelho, o microfone exige endereço seguro (https).
- Em ambiente com TV ou conversa, "Pode falar" pode aparecer por engano de vez em quando.

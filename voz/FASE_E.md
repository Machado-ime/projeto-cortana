# Fase E: escuta que permanece, conversa contínua e avisos

O que mudou depois do primeiro uso real, em que o chamado não funcionou.

## A escuta
- Quem liga a escuta uma vez a encontra ligada na próxima abertura, até desligar. Ela só volta sozinha se o navegador já tiver a permissão do microfone.
- A aba mais nova assume a escuta; a antiga avisa.
- A faixa mostra o som que chega. Diz quando o microfone está sem som e quando quase ouviu o nome.
- O registro (`journalctl --user -u cortana | grep escuta`) guarda o que ela fez: ligou, com qual microfone, chamou, com que nota. Nunca guarda o som nem o que foi dito.
- Se o detector chamou mas o nome não veio na transcrição, a tela mostra o que ouviu e pergunta se era com ela. Some em 12 s, e nada é enviado sem o clique.

## A conversa contínua
Depois de responder a uma pergunta falada, ela ouve por 8 s sem exigir o nome. Silêncio, "obrigado", "só isso" ou "Encerrar" voltam a exigi-lo. Nessa janela, a fala de outra pessoa também conta.

## Os avisos
Ela não fala sem ser chamada. Um halo âmbar na esfera diz que há um aviso novo; "Cortana, o que foi?" ou o botão "Ouvir" fazem ela contar. E-mail aparece só no sino.

## A transcrição
Medida com 24 comandos sintéticos e 12 frases lidas por brasileiros (FLEURS), em 6 processos:

| Programa | Comando, mediana | Erro em comandos | Erro nas frases lidas |
|---|---|---|---|
| Whisper small, janela inteira | 5,9 s | 6,5% | 7,8% |
| Whisper small, janela ajustada | 3,6 s | 8,5% | 7,8% |
| Parakeet TDT 0.6b v3 int8 | 0,8 s | 7,2% | 3,4% |

A amostra é pequena: a diferença de velocidade é clara, a de erro em comandos não.

## O que falta conferir
Tudo foi testado no navegador com voz sintética. A voz real, no microfone real, ainda não.

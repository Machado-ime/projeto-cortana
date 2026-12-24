# Fase E: escuta que permanece, conversa contínua e avisos

O que mudou depois do primeiro uso real, em que o chamado não funcionou.

## A escuta
- Quem liga a escuta uma vez a encontra ligada na próxima abertura, até desligar. Ela só volta sozinha se o navegador já tiver a permissão do microfone.
- A aba mais nova assume a escuta; a antiga avisa.
- A faixa mostra o som que chega. Diz quando o microfone está sem som e quando quase ouviu o nome.
- O registro (`journalctl --user -u cortana | grep escuta`) guarda o que ela fez: ligou, com qual microfone, chamou, com que nota. Nunca guarda o som nem o que foi dito.
- Se o detector chamou mas o nome não veio na transcrição, a tela mostra o que ouviu e pergunta se era com ela. Some em 12 s, e nada é enviado sem o clique.

Quem nunca escolheu vê um convite para ligar a escuta perto do campo de texto. "Agora não" o tira de vez.

### Sensibilidade
O detector passou a aceitar uma nota de 0,3 em um bloco (antes, 0,5 em dois seguidos). A chamada fraca, abaixo da regra antiga, só vale se a transcrição trouxer o nome, e se não trouxer nada aparece na tela. Enquanto ela fala, só a chamada forte interrompe.

Com 72 frases de vozes sintéticas, contando as que o detector percebe e, depois, as que a transcrição também confirma:

| Condição | Regra antiga, detector | Regra nova, detector | Regra nova, confirmadas |
|---|---|---|---|
| Limpo | 64 | 70 | 69 |
| Volume a 10% | 63 | 68 | 66 |
| Volume a 3% | 60 | 68 | 67 |
| Com ruído | 58 | 64 | 61 |
| Volume a 20%, com ruído | 59 | 65 | 56 |

Em 3,2 horas de brasileiros lendo (FLEURS), o detector disparou 23 vezes (antes, 6) e a transcrição recusou todas. Das 24 frases com palavras parecidas, até 2 dispararam e nenhuma passou.

## A conversa contínua
Depois de responder a uma pergunta falada, ela ouve por 8 s sem exigir o nome. Silêncio, "obrigado", "só isso" ou "Encerrar" voltam a exigi-lo. Nessa janela, a fala de outra pessoa também conta.

Se uma resposta automática, como o resumo da manhã, começar enquanto você fala, a pergunta espera e segue em seguida.

## Interromper a fala
Enquanto ela fala, só o nome é ouvido. "Cortana" cala a voz e abre a próxima pergunta. Se o texto que ela lê tem a palavra "Cortana", isso fica desligado, para ela não se chamar.

Medido sem o cancelamento de eco do navegador: em 9,8 minutos da voz dela, nenhum disparo. Com a voz dela a 10% do volume por cima, o nome foi percebido em 51 de 72 frases; a 30%, em 35 de 72. Sem nada por cima, 64 de 72. Com fone de ouvido deve funcionar melhor que com caixas de som altas.

## Os avisos
Ela não fala sem ser chamada. Um halo âmbar na esfera diz que há um aviso novo; "Cortana, o que foi?" ou o botão "Ouvir" fazem ela contar. E-mail aparece só no sino.

## A transcrição
Medida com 24 comandos sintéticos e 12 frases lidas por brasileiros (FLEURS), com 6 núcleos:

| Programa | Comando, mediana | Erro em comandos | Erro nas frases lidas |
|---|---|---|---|
| Whisper small, janela inteira | 5,9 s | 6,5% | 7,8% |
| Whisper small, janela ajustada | 3,6 s | 8,5% | 7,8% |
| Parakeet TDT 0.6b v3 int8 | 0,8 s | 7,2% | 3,4% |

Por isso o Parakeet passou a ser o padrão (`motor/ouvir.ts`). O Whisper fica de reserva: entra se o Parakeet não estiver instalado, falhar ou houver menos de 2 GB livres. `CORTANA_TRANSCRICAO=whisper` força a reserva. O Parakeet ocupa cerca de 0,9 GB, e até 1,3 GB com 2 minutos de áudio.

Com a escuta ligada, a transcrição e a voz continuam abertas enquanto sobrar memória; senão, a primeira chamada depois de 10 minutos esperaria os dois abrirem. A primeira frase longa da resposta é partida em uma vírgula, para a fala começar antes: 1,5 s em vez de 3,6 s em um exemplo.

A amostra é pequena: a diferença de velocidade é clara, a de erro em comandos não.

## O que falta conferir
Tudo foi testado no navegador com voz sintética. A voz real, no microfone real, ainda não.

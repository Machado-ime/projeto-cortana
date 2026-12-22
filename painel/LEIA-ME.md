# Painel visual da Cortana (Fase 1)

Uma tela dentro do OpenClaw com a esfera, uma caixa de mensagem e seis painéis
de demonstração.

## Como abrir

<http://127.0.0.1:18789/dashboard/main/cortana>

Para ver só o painel, use **Focus** na barra da tarefa. **Restore split** traz a
conversa de volta. A resposta da Cortana aparece na conversa, não no painel.

## Como enviar uma mensagem

1. Escreva na caixa e aperte Enter ou **Enviar**.
2. O OpenClaw pede sua confirmação. Aceite.
3. A mensagem entra na conversa "Cortana" e a IA responde lá.

Só o passo 3 usa o seu plano. Abrir, olhar e animar o painel não gasta nada.

## Os arquivos

| Arquivo | Para que serve |
| --- | --- |
| `cortana-painel.html` | O painel: aparência, conteúdo e comportamento |
| `publicar.py` | Copia o painel para dentro do OpenClaw |

## Como foi criado

Três ideias bastam para entender:

- **Widget**: uma página pequena que o OpenClaw mostra numa área isolada. Ela não
  enxerga seus arquivos, o terminal nem a chave do Gateway.
- **Dashboard**: o quadro de widgets de uma conversa. O nosso pertence à conversa
  "Cortana" (`agent:main:cortana`).
- **Ponte**: a única saída do widget, `window.openclaw.prompt.send(texto)`. Só
  funciona logo após um clique ou uma tecla sua.

A esfera é desenhada com contas de círculo em um `<canvas>`, sem baixar nada.

**Diferença em relação à especificação.** Ela pedia a ferramenta `show_widget`.
Na versão instalada (2026.12.16), essa ferramenta só atende pedidos feitos com o
Control UI aberto, e recusou o pedido da linha de comando. O `publicar.py` usa
`board.widget.put`, o método documentado que o `show_widget` chama por dentro
para gravar. O resultado é o mesmo tipo de widget, e publicar assim não usa IA.

## Como atualizar

1. Edite `cortana-painel.html`. As cores estão no começo, em `:root`.
2. Publique, dentro da pasta do projeto:

   ```bash
   python3 painel/publicar.py
   ```

O nome `cortana-painel` é fixo, então publicar de novo troca o conteúdo do mesmo
widget. Não mude esse nome.

## O que ainda é demonstração

- Agenda, Tarefas, Projetos, Arquivos, Sistema e Configurações: só aparência.
  Nenhum lê dados nem responde a cliques.

## Limitações

- O painel não recebe a resposta da IA nem sabe quando ela está pensando.
- Cada envio pede confirmação. Existe uma permissão (`prompt`) que dispensa esse
  passo. Ela não foi pedida, por segurança.
- O OpenClaw aceita no máximo 10 mensagens por minuto e 4.000 caracteres por
  mensagem. Textos que começam com `/` são recusados.
- O texto digitado se perde se a página for recarregada.
- As cores são fixas e não acompanham o tema do OpenClaw.

## Para as próximas fases

- Ligar o painel Tarefas à lista que já existe em `tarefas/`.
- Agenda do Google, voz e as demais integrações, uma por vez.

# Cortana: a interface (HUD)

A tela da Cortana. Quem a serve é o motor (`motor/`), que fica sempre ligado: não é preciso deixar terminal aberto nem parear.

## Abrir

**http://localhost:5173**, no navegador do Windows. Se não abrir, veja [motor/LEIA-ME.md](../motor/LEIA-ME.md).

## Usar

- **Aprovar e Negar:** toda mudança aparece acima do campo de texto, com o conteúdo exato. Nada é gravado sem o clique em Aprovar. **Corrigir** abre um campo para dizer o que mudar, e ela pede de novo. Um pedido que não dá para desfazer, ou feito com um arquivo ou e-mail na conversa, vem com outra cor e o motivo. O pedido vale 10 minutos.
- **Linha do dia**, embaixo da esfera: o que acontece agora ou o próximo compromisso, com o plano aprovado.
- **Sino**, no topo: lembretes que chegaram e vencimentos próximos, ainda sem resposta. **Concluir** marca a tarefa como feita, **Adiar** muda a hora do lembrete, e **Dispensar** só tira o aviso dali. Nesses botões, o clique já é a aprovação. O aviso também fica na conversa, menos os e-mails, que ficam só no sino. Ali também se ligam as **notificações do Windows**, que aparecem quando a tela está em outra janela, sem mostrar o texto da resposta.
- **Clipe**, à esquerda do campo: anexa um PDF, uma imagem (PNG ou JPG) ou um texto (TXT ou MD), um por mensagem, até 10 MB. Escreva ou fale a pergunta e envie. O arquivo continua valendo nas perguntas seguintes. O conteúdo vai para a Anthropic, e arquivo longo gasta mais do plano. Da foto sai antes a localização guardada nela.
- **Direto dos seus dados:** perguntas simples, como "o que eu tenho hoje?", "agenda de amanhã", "minhas tarefas" ou "meus vencimentos", são respondidas na hora, sem gastar o plano. **Perguntar à Cortana** manda a mesma pergunta para ela pensar.
- **Parar** interrompe a resposta; leva uns 2 segundos. **Tentar de novo** aparece quando a última resposta falhou e repete a pergunta, com o mesmo arquivo.
- **Comandos com `/`:** `/google_calendar`, `/tarefas`, `/noticias`, `/pesquisa_com_fontes`, `/resumo_da_manha` e as variações da agenda. Texto comum também funciona.
- **Menu:** Projetos liga e abre o OpenProject. Agenda abre a Google Agenda em outra aba, na conta em uso no navegador. Sistema mostra os dados do Windows (processador, memória, armazenamento, bateria, rede), enquanto estiver aberto, e quanto do seu plano do Claude já foi usado.
- **Conversas:** em Configurações. **Nova conversa** guarda a atual em **Conversas anteriores**, onde dá para procurar, abrir de novo e apagar. Ficam só neste computador.
- **Aparelhos:** em Configurações, para usar a Cortana pelo celular. Vem desligado; veja [motor/LEIA-ME.md](../motor/LEIA-ME.md#uso-pelo-celular).

## Falar com ela

Antes da primeira vez, instale a transcrição e a fala (sem `sudo`):

```bash
~/projeto_cortana/voz/instalar.sh
```

1. Clique no microfone, ao lado de **Enviar**. Na primeira vez, o navegador pede permissão.
2. Fale. A faixa acima do campo mostra "Microfone ligado" e o tempo.
3. Clique de novo para encerrar. O texto aparece como mensagem sua e é enviado sozinho.

**Refazer** recomeça a gravação e **Descartar** joga fora. O limite é de 2 minutos; ao atingi-lo, a gravação encerra e é enviada. O áudio é transcrito neste computador, passa só pela memória e não é guardado. O microfone fica desligado fora da gravação.

## Chamar pelo nome

1. Clique em **Escuta desligada**, no topo, e permita o microfone. A faixa mostra "Microfone ligado".
2. Diga "Cortana, que horas são?", numa frase só, ou diga "Cortana", espere "Pode falar" e pergunte.
3. Ela envia sozinha quando você para de falar.

O som do ambiente é examinado dentro do navegador e esquecido; nada é gravado antes do nome. **Desligar a escuta** fecha o microfone na hora. Ela começa desligada toda vez que a página abre.

## Ouvir a resposta

A Cortana fala a resposta quando termina de escrever, com voz gerada neste computador.

- **Parar a fala** cala na hora; **Ouvir de novo** recomeça. Abrir o microfone ou enviar outra mensagem também cala.
- **Voz ligada / Voz desligada**, no topo, vale para as próximas respostas e fica lembrado.
- Código, links longos e o fim de respostas compridas ficam só na tela.

## Como as peças se encaixam

```
Navegador (Windows)                Ubuntu (WSL2)
tela  <->  conversa  <-- HTTP -->  motor  ->  Claude
```

| Arquivo | Responsabilidade |
|---|---|
| `src/usarCortana.ts` | Liga a tela ao motor: avisos em `/motor/eventos`, pedidos por POST |
| `src/motor/conversa.ts` | Regras da conversa, sem tela e sem rede: não duplicar, saber o que está em andamento |
| `src/motor/novidades.ts` | O que merece notificação, e o texto da linha do dia |
| `src/motor/anexo.ts` | Recusar cedo o arquivo que não serve; regravar a imagem, para reduzir e tirar a localização |
| `src/voz/` | Gravar o microfone, perceber o nome, pedir a transcrição e tocar a fala |
| `servidor/transcricao.ts` | Receber o áudio e devolver o texto com o whisper.cpp, a reserva do Parakeet (`motor/ouvir.ts`). Roda dentro do motor |
| `src/componentes/` | O que você vê: esfera, conversa, aprovações, microfone e módulos |
| `src/estilo.css` | Cores e disposição. As cores ficam no topo |

## Mexer no código

```bash
npm start      # confere, monta a tela e reinicia a Cortana
npm test       # regras e voz, sem IA
npm run dev    # modo de edição, em http://localhost:5174
```

`npm run dev` conversa com a Cortana de verdade: o que você enviar por ali entra na sua conversa.

## O que ela ainda não faz

- Tarefas funciona pela conversa, sem painel próprio.
- Não abre Word nem planilha: salve em PDF antes de anexar.

## Problemas comuns

| Aparece | O que fazer |
|---|---|
| "Conexão perdida. Tentando de novo" | A Cortana está reiniciando ou parada: `systemctl --user status cortana` |
| "A transcrição não está instalada" ou "A voz não está instalada" | Rode `voz/instalar.sh` |
| Ela não atende pelo nome | Veja se a faixa diz "Microfone ligado". Fale "Cortana" sem pressa |
| "O navegador não liberou o microfone" | Clique no ícone ao lado do endereço e permita o microfone |
| A transcrição ou a fala demora muito | Outro programa pesado, como o Ollama, está usando o processador |

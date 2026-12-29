# Cortana: a interface (HUD)

A tela da Cortana. Quem a serve é o motor (`motor/`), que fica sempre ligado: não é preciso deixar terminal aberto nem parear.

## Abrir

**http://localhost:5173**, no navegador do Windows. Se não abrir, veja [motor/LEIA-ME.md](../motor/LEIA-ME.md).

## Usar

- **Aprovar e Negar:** toda mudança aparece acima do campo de texto, com o conteúdo exato. Nada é gravado sem o clique em Aprovar. Várias mudanças vêm em um pedido só, com uma caixa para cada: desmarque o que não quiser. **Corrigir** abre um campo para dizer o que mudar, e ela pede de novo. Um pedido que não dá para desfazer vem com outra cor e o motivo. Com um arquivo ou e-mail na conversa, a pesquisa na web e as mudanças na Nutrição também esperam o seu clique. O pedido vale 10 minutos. Pelo campo de texto, "não" também nega, e outro texto vira a correção; aprovar é só pelo botão.
- **Linha do dia**, embaixo da esfera: o que acontece agora ou o próximo compromisso, com o plano aprovado.
- **Sino**, no topo: lembretes que chegaram e vencimentos próximos, ainda sem resposta. **Concluir** marca a tarefa como feita, **Adiar** muda a hora do lembrete, **Já resolvi** é para o vencimento pago ou renovado, e **Dispensar** só tira o aviso dali; **Dispensar todos** limpa o sino. O que perde o sentido sai sozinho, como um compromisso que já acabou. Nesses botões, o clique já é a aprovação. O aviso também fica na conversa, menos os e-mails, que ficam só no sino. Ali também se ligam as **notificações do Windows**, que aparecem quando a tela está em outra janela, sem mostrar o texto da resposta.
- **Escrever sem esperar:** enquanto ela responde, o que você enviar fica na fila e vai em seguida. Sem internet, espera e sai sozinho quando a conexão voltar; depois de 10 minutos, ela pergunta antes. O texto pela metade continua no campo se a página fechar.
- **Em cada resposta:** copiar e ouvir. O lápis ao lado da sua última pergunta, ou a seta para cima, traz o texto de volta para corrigir.
- **Clipe**, à esquerda do campo: anexa um PDF, uma imagem ou um texto (TXT ou MD), um por mensagem, até 10 MB; a foto grande é reduzida antes. Também dá para arrastar o arquivo até a tela ou colar uma imagem. Escreva ou fale a pergunta e envie. O arquivo continua valendo nas perguntas seguintes. O conteúdo vai para a Anthropic, e arquivo longo gasta mais do plano. Da foto sai antes a localização guardada nela.
- **Direto dos seus dados:** perguntas simples, como "o que eu tenho que fazer hoje?", "agenda de amanhã", "minhas tarefas", "meus vencimentos", "vai chover hoje?" ou "que horas são?", são respondidas na hora, sem gastar o plano. A primeira traz o mesmo dia do painel Tarefas, só com o que falta. **Perguntar à Cortana** manda a mesma pergunta para ela pensar.
- **Mandar na tela**, escrevendo ou falando: "abre as tarefas" (ou projetos, sistema, configurações, agenda, nutrição, avisos), "fecha", "liga a voz", "desliga a voz", "liga a escuta", "recolhe o chat", "abre o chat", "para", "repete", "nova conversa", "desliga o OpenProject". Acontece na hora e não vira mensagem. Só vale a frase curta: com mais palavras, é assunto para ela. A Agenda abre em outra aba, e o navegador só deixa se a frase for escrita.
- **Parar** interrompe a resposta; leva uns 2 segundos. **Tentar de novo** aparece quando a última resposta falhou e repete a pergunta, com o mesmo arquivo.
- **Comandos com `/`:** `/google_calendar`, `/tarefas`, `/noticias`, `/pesquisa_com_fontes`, `/resumo_da_manha` e as variações da agenda. Texto comum também funciona.
- **Menu:** Projetos mostra as tarefas abertas dos seus projetos, mesmo com o OpenProject desligado; ali ele liga, abre e desliga, e sozinho ele desliga depois de 1 hora sem uso. Tarefas abre [o seu dia](#tarefas-o-seu-dia) e Nutrição, [o que você come](#nutrição). Agenda abre a Google Agenda em outra aba, na conta em uso no navegador. Sistema mostra, enquanto estiver aberto, os dados do Windows (processador, memória, disco, bateria, rede), quanto do seu plano do Claude já foi usado e se cada coisa que ela usa está funcionando: agenda, e-mail, Nutrição, projetos e celular.
- **Conversas:** em Configurações. **Nova conversa** guarda a atual em **Conversas anteriores**, onde dá para procurar, abrir de novo e apagar. Ficam só neste computador.
- **Aparelhos:** em Configurações, para usar a Cortana pelo celular. **Autorizar aparelho** mostra um QR code: com o Tailscale ligado no telefone, aponte a câmera, confira o código e toque em **Entrar**. Se a câmera não ler, digite o endereço e o código. Use no telefone o mesmo navegador em que vai criar o ícone, porque a autorização vale para ele. Vem desligado; veja [motor/LEIA-ME.md](../motor/LEIA-ME.md#uso-pelo-celular). Lá, o Voltar do telefone fecha o painel aberto.
- **Recolher a conversa:** a alça **Conversa**, entre a esfera e o chat, esconde o chat e dá a largura toda ao resto; ela fica na borda direita para abrir de novo. No telefone, é a seta ao lado do estado. Também vale "recolhe o chat" e "abre o chat". A escolha continua ao recarregar. Recolhida, ela ainda ouve e responde falando; a alça fica âmbar quando chega uma resposta. Pedido de aprovação ou erro abre a conversa sozinho.
- **Versão nova:** a tela se atualiza sozinha quando ninguém está mexendo nela; se não der, aparece o botão **Atualizar**.

## Tarefas: o seu dia

O dia inteiro em uma tela, sem usar IA. Aqui, cada clique já é a aprovação.

- **Em volta da esfera:** o dia, das 6h à meia-noite. Por fora, a agenda; por dentro, o que há para fazer. Embaixo, o que fazer agora e o que vem depois.
- **Nova tarefa:** escreva como fala, "dentista sexta 14h" ou "estudar controle toda segunda". O dia, a hora do aviso e a repetição aparecem antes de guardar; toque em um deles para devolvê-lo ao texto. Em "aula das 14h às 15h", ela avisa às 14h.
- **Horários, Para hoje e Rotina:** marque o que fez. Toque no nome para mudar, apagar ou achar um horário livre no dia. Um compromisso abre na Google Agenda, que é onde ele muda.
- **Esvaziar a cabeça:** escreva ou fale tudo o que tem para fazer, fora de ordem. Ela devolve a lista separada para o seu Aprovar. É por onde começar.
- **Montar meu dia:** pede o plano pela conversa. A proposta espera na tela o seu Aprovar. A partir das 20h, o botão monta o dia de amanhã.
- **Ficou para trás:** o que passou da hora ou sobrou de ontem. **Encaixar no resto do dia**, **Levar tudo para amanhã** ou resolva um por um.
- **Refeições:** o que foi registrado e o que está planejado na Nutrição. **Anotar** abre um campo ali mesmo: "2 ovos e 1 pão francês". Ela mostra o que entendeu, e **Gravar** guarda. **Repetir** grava de novo, com um toque, o que você comeu da última vez nessa refeição.
- **Projetos:** os próximos passos, de quando o OpenProject esteve ligado pela última vez. **Fazer hoje** põe um deles no plano; toque no nome para dividi-lo em passos menores.

Em cima, os próximos 7 dias. O que não pôde ser lido aparece como falha, nunca como um dia livre.

## Nutrição

O programa de Nutrição inteiro no centro da tela, no computador e no telefone: registro do que comeu, alimentos, semana, receitas, despensa, compras e histórico. O guia dele está em [meal-planner/LEIA-ME.md](../meal-planner/LEIA-ME.md).

**Medidas** é a única aba que vem da Cortana, e não do programa: os resultados dos seus exames. Aparece quando há algum guardado. Mostra o último, a mudança desde o anterior, o gráfico no tempo, o laudo com as referências dele e a tabela. A Cortana não os lê. Para guardar outro, mande o arquivo no chat do projeto.

- Continua aberto ao recarregar a página. **Fechar**, "fecha" ou o Voltar do telefone voltam para a esfera.
- Depois de cada resposta da Cortana, ele lê os dados de novo e mostra o que ela anotou, sem apagar o que você estiver escrevendo.
- **Ditar**, no Registro, usa o mesmo microfone e a mesma transcrição da conversa: a página pede, e `Nutricao.tsx` grava e devolve o texto. Enquanto você dita, a Cortana para de falar e não escuta o próprio nome.
- No telefone, ele cobre a conversa. Se ela pedir uma aprovação, o aviso aparece em cima, com **Ver**.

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
- No Android, a página não pede o cancelamento de eco do microfone: ele poria o telefone em modo de chamada, e a fala não sairia pelo alto-falante. Por isso, interromper a fala chamando pelo nome pode falhar ali; use **Parar a fala**.

## Como as peças se encaixam

```
Navegador (Windows)                Ubuntu (WSL2)
tela  <->  conversa  <-- HTTP -->  motor  ->  Claude
```

| Arquivo | Responsabilidade |
|---|---|
| `src/qr.ts` | Desenhar o QR code que autoriza o telefone, sem biblioteca, e ler o código do endereço |
| `src/usarCortana.ts` | Liga a tela ao motor: avisos em `/motor/eventos`, pedidos por POST, e a fila do que ainda não foi |
| `src/usarPagina.ts` | O botão Voltar e a troca pela versão nova |
| `src/motor/conversa.ts` | Regras da conversa, sem tela e sem rede: não duplicar, saber o que está em andamento |
| `src/motor/comandos.ts` | As frases que a própria tela obedece |
| `src/motor/tarefas.ts`, `src/usarDia.ts` | O painel Tarefas: as regras que montam o dia e entendem a frase; ler o dia do motor e levar os cliques |
| `src/motor/saude.ts`, `src/motor/exames.ts`, `src/saude.css` | O painel Saúde: o formato dos dados, a conta do costume e os exames; as cores e a disposição |
| `src/motor/novidades.ts` | O que merece notificação, e o texto da linha do dia |
| `src/motor/anexo.ts` | Recusar cedo o arquivo que não serve; regravar a imagem, para reduzir e tirar a localização |
| `src/voz/` | Gravar o microfone, perceber o nome, pedir a transcrição e tocar a fala |
| `servidor/transcricao.ts` | Receber o áudio e devolver o texto com o whisper.cpp, a reserva do Parakeet (`motor/ouvir.ts`). Roda dentro do motor |
| `src/componentes/` | O que você vê: esfera, conversa, aprovações, microfone e módulos. `Nutricao.tsx` é só a moldura: a página é a de `meal-planner/frontend/` |
| `src/estilo.css`, `src/tarefas.css` | Cores e disposição; o painel Tarefas. As cores ficam no topo do primeiro |

## Saúde

**O painel está fora da tela desde 29/12/2026, a pedido.** O código e as medidas continuam guardados. Para ele voltar, troque `SAUDE_NA_TELA` para `true` em `src/motor/saude.ts` e rode `npm start`. Os exames ficam na Nutrição e não dependem disso. O resto desta seção vale com o painel ligado.

**Até o relógio mandar a primeira medida, os números são inventados,** e a tela avisa isso o tempo todo. Depois, só aparecem os seus; o que o relógio não manda fica como "Ainda não chegou".

- **Medidas:** batimento em repouso, variabilidade, oxigênio, respiração, pressão, sono, passos e peso. Toque em uma para ver o gráfico dela.
- **Seu costume:** a faixa cinza é onde a medida ficou em 9 de cada 10 dias, nas 4 semanas anteriores. O que sai dela aparece no alto. É comparação com você, não diagnóstico, e só existe a partir de 7 medidas.
- **O dia:** batimentos por hora, a noite por fases e os treinos. Mude de dia pelas setas ou tocando no gráfico. Dia sem medida fica vazio, nunca zero.
- **Privacidade:** não usa IA, e a Cortana não tem ferramenta para ler estes dados.
- **Exames:** ficam na Nutrição, na aba [Medidas](#nutrição).

### Ligar o relógio

Feito para um Amazfit com o app Zepp, em um telefone Android que já usa o Tailscale. Outro relógio serve, se o app dele escrever no Health Connect.

1. No **Zepp**, em Perfil, Vincular contas de terceiros, **Health Connect**, permita as medidas que quiser. Os nomes podem mudar com a versão.
2. Instale o **Life Dashboard**, grátis no [F-Droid](https://f-droid.org/packages/com.owen282000.lifedashboard/) ou no [GitHub](https://github.com/owen282000/life-dashboard-companion-app/releases/latest), pago no Google Play. Escolha só Health Connect. O acesso ao uso do telefone não é necessário.
3. Na tela do computador, em Saúde, toque em **Ligar o relógio** e **Mostrar o QR code**. No app, **Scan a pairing code** e **Pair**.
4. No app, dê a permissão de leitura do Health Connect e ligue: passos, sono, batimentos, repouso, variabilidade, oxigênio, respiração, pressão, peso e exercícios. A opção *The essentials* deixa de fora parte delas.
5. Toque em **Sync Now**. O primeiro envio traz os últimos 7 dias; **Send history** traz os anteriores.

As medidas não são ao vivo: dependem de o relógio passar ao Zepp, e o Zepp, ao Health Connect. Se o computador estiver desligado, o app guarda e manda depois.

Em Saúde, **Relógio e telefone**, no fim da tela do computador:

- **Parar de receber:** nada mais é guardado, e o que já chegou fica. O telefone guarda o que mandaria e entrega quando você tocar em **Ligar de novo**.
- **Desligar o telefone:** a chave dele deixa de valer. Para voltar, só com outro QR code.
- **Apagar as medidas:** apaga deste computador tudo o que chegou.

O que mostrar segue ideias do [Open Wearables](https://github.com/the-momentum/open-wearables) (MIT), do [HealthQuery](https://github.com/nikira-studio/healthquery) (MIT) e do [OpenVitals](https://github.com/Hale-MTU/OpenVitals) (AGPL-3.0), sem código copiado.

## Mexer no código

```bash
npm start      # confere, monta a tela e reinicia a Cortana
npm test       # regras e voz, sem IA
npm run dev    # modo de edição, em http://localhost:5174
```

`npm run dev` conversa com a Cortana de verdade: o que você enviar por ali entra na sua conversa.

## O que ela ainda não faz

- Não cria nem muda compromissos: prepara, e quem salva é você, na Google Agenda.
- Não abre Word nem planilha: salve em PDF antes de anexar.

## Problemas comuns

| Aparece | O que fazer |
|---|---|
| "Conexão perdida. Tentando de novo" | A Cortana está reiniciando ou parada: `systemctl --user status cortana` |
| "A transcrição não está instalada" ou "A voz não está instalada" | Rode `voz/instalar.sh` |
| Ela não atende pelo nome | Veja se a faixa diz "Microfone ligado". Fale "Cortana" sem pressa |
| "O navegador não liberou o microfone" | Clique no ícone ao lado do endereço e permita o microfone |
| A transcrição ou a fala demora muito | Outro programa pesado, como o Ollama, está usando o processador |

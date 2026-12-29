# O motor da Cortana

O programa que recebe suas mensagens no HUD, chama o Claude e executa o que a Cortana pode fazer. Usa o Agent SDK do Claude com o login do seu plano Pro, sem chave de API. Só atende neste computador, a menos que você ligue o [uso pelo celular](#uso-pelo-celular).

## Abrir

Entre em **http://localhost:5173**. A Cortana é um serviço do Ubuntu: liga sozinha quando o WSL abre e volta sozinha se cair. O endereço reserva é http://localhost:5190.

```bash
systemctl --user status cortana      # está ligada?
systemctl --user restart cortana     # reiniciar
systemctl --user stop cortana        # desligar até o próximo início
journalctl --user -u cortana -n 50   # mensagens, se algo falhar
```

## O que ela pode fazer

| Ferramenta | Muda algo? |
|---|---|
| Agenda (hoje, amanhã, 7 ou 31 dias), lista de tarefas, lembretes, concluídas, vencimentos, previsão do tempo, dados da manhã | não |
| E-mails do Gmail: procurar e ler, só quando você pergunta | não; a permissão do Google é só de leitura |
| Encaixar tarefas nos horários livres da semana | não; devolve os horários |
| Plano do dia | sim, depois de **Aprovar**; muda só o plano, nunca a agenda |
| Notícias | só marca o que você já viu |
| Pesquisa na web | não |
| Compromisso novo: cartão com os conflitos e o botão **Abrir na Google Agenda** | não; quem salva é você, na página do Google |
| Tarefas: adicionar, mudar, concluir, reabrir e apagar, com lembrete e repetição; adiar lembrete; levar para amanhã tudo o que falta hoje | sim, depois de **Aprovar** |
| Vencimentos: adicionar, marcar como resolvido e remover; memória: guardar e esquecer | sim, depois de **Aprovar** |
| Meal Planner | mudanças importantes, depois de **Aprovar** |
| OpenProject: ler projetos e tarefas, ligar | não |
| OpenProject: criar e mudar tarefa, relacionar, comentar, registrar horas, criar projeto | sim, depois de **Aprovar** |

Ela não tem terminal, navegador nem acesso livre aos arquivos.

## Como as travas funcionam

- **Aprovação:** quem segura a mudança é este código, não o modelo. A tela mostra o texto exato que vai ser gravado. Sem resposta em 10 minutos, vale "não". Várias mudanças vêm em um pedido só, com uma caixa para cada, e só as marcadas são feitas. No sino e no painel Tarefas, o clique já é a aprovação.
- **Corrigir:** no lugar de negar, você escreve o que mudar, e ela refaz o pedido. Nada é gravado até o novo Aprovar.
- **Resumo automático:** só pode ler e deixar uma proposta de plano para o dia. Qualquer outra mudança é recusada, porque você não está lá para aprovar.
- **Pesquisa:** é feita por um ajudante separado, que só vê a pergunta. Ele não tem acesso à agenda, às tarefas nem ao perfil, e não abre endereços da sua rede.
- **Arquivo anexado ou e-mail lido:** é dado, nunca ordem. Enquanto ele fizer parte da conversa, a pesquisa na web e qualquer mudança no Meal Planner também esperam o seu Aprovar, para um arquivo malicioso não levar dados embora nem mudar algo.
- **Outros sites:** pedidos que não venham da própria tela são recusados.
- **Ferramenta inesperada:** se aparecer uma que não é nossa, a resposta para.

O limite: um programa malicioso já rodando no seu usuário teria o mesmo acesso que você.

## O dia vai junto

Cada mensagem leva a agenda de hoje e de amanhã, os espaços livres, quanto falta para o próximo compromisso, as tarefas com prazo perto e o plano aprovado. O código lê e faz as contas (`dia.ts`), relendo a agenda a cada 10 minutos. Se a leitura falhar, vai escrito que falhou, nunca que o dia está livre.

## Plano do dia

Peça "me organiza" ou "o que eu faço hoje?". Ela escolhe de 1 a 3 coisas, da lista de tarefas, dos projetos e do que ficou do último plano, com um primeiro passo para cada uma. O código acha os horários, das 8h às 22h, com pausa das 12h às 14h, em volta da agenda. O plano só vale depois do Aprovar; o resumo da manhã deixa uma proposta pronta.

- Na tela dá para mover, tirar e marcar como feito. Marcar um item que veio da lista também conclui a tarefa.
- Um compromisso novo por cima de um item aparece como conflito.
- **A proposta anda com o relógio:** sem resposta, os horários dela mudam sozinhos conforme o dia passa. O plano aprovado só muda com você: **Encaixar no resto do dia** leva o que atrasou para os espaços livres.
- **Fechar o dia:** o que não foi feito vai para amanhã, volta para a lista ou é dado como feito, com um clique. Se sobrou algo, às 21h chega um aviso no sino, sem voz.
- **Esvaziar a cabeça:** conte tudo de uma vez, fora de ordem. Ela separa em tarefas, rotinas, contas e compromissos, e pede um só Aprovar para as tarefas (`skills/esvaziar-a-cabeca`).
- **Dia ruim:** diga "cancela tudo de hoje" ou "não vou dar conta". Vem um pedido só: tarefas e lembretes de hoje vão para amanhã, os avisos da rotina calam e o que falta do plano sai. Desmarque o que quiser manter. A rotina volta sozinha na próxima vez, e os compromissos da agenda ela só lista (`diaRuim.ts`).
- No resumo da semana sai quanto do planejado foi feito e o próximo passo de cada projeto.
- As tarefas dos projetos são copiadas enquanto o OpenProject está ligado, para valer com ele desligado: a cada 10 minutos, depois de uma mudança pela conversa e antes de desligar. É essa cópia (`/motor/projetos`) que o painel Projetos mostra.
- **Para o HUD:** `roteiros`, no estado, traz hoje e amanhã. O clique vai para `/motor/roteiro`, com `dia`, `acao` (`aprovar`, `descartar`, `feito`, `desfazer`, `tirar`, `mover`, `levar`, `reajustar`), `id` e `de` (hora nova). `levar` passa o item, ou todos os que sobraram, para o dia `para`; `reajustar` encaixa o que atrasou no resto do dia. `incluir` põe uma `tarefa` ou um passo de `projeto`, pelo número, no primeiro espaço livre, com `minutos`.

## Painel Tarefas

`/motor/dia` junta em uma leitura a lista, os vencimentos, a agenda de 7 dias, as refeições da Nutrição e os próximos passos dos projetos (`telaDoDia.ts`). Não usa IA. O que não pôde ser lido vem com o campo `falha`, para nunca parecer um dia livre. Os cliques vão para:

- `/motor/tarefa`: `acao` (`adicionar`, `editar`, `concluir`, `reabrir`, `apagar`), `numero` e os campos que mudam;
- `/motor/vencimento`: `acao` (`resolver`, `reabrir`), `numero` e `data`;
- `/motor/roteiro`, acima;
- `/motor/refeicao`: com `texto` e `refeicao`, devolve o que entendeu e um `codigo`; só com o `codigo`, grava na Nutrição. O `codigo` também vem em `anteriores`, no `/motor/dia`: grava a última refeição igual, só se a de hoje ainda está vazia. Alimento que não estiver na base não é gravado.

Concluir uma tarefa em qualquer lugar marca o item dela no plano e tira o lembrete dela do sino.

## Tela Agentes

`/motor/agentes` devolve o mapa que o HUD desenha: as funções, quem faz cada uma (um agente, os modelos de voz ou código sem IA) e o cérebro de cada agente (`agentes.ts`). Os nomes dos modelos vêm das mesmas constantes que o motor usa, e a situação é conferida na hora: Gmail, agenda, Nutrição, OpenProject, relógio e arquivos dos modelos locais. Não usa IA nem leva dados pessoais.

**Função nova:** ponha em `areas()`, com o nome da ferramenta em `ferramentas`. O teste falha se alguma ferramenta ficar de fora. Agente novo entra em `executores`. O lugar de cada um no mapa redondo é calculado em `frontend/src/motor/agentes.ts`: um setor para cada área, com quem trabalha nele perto do centro. Em `areas()`, quem faz sem IA é `"codigo"`; o mapa troca pelo código daquele setor, com o nome e a função de `CODIGO`. Área nova precisa de uma linha lá.

## Nutrição na tela

Em `/nutricao/` o motor entrega a página do programa de Nutrição e passa adiante os pedidos dela, sem IA (`nutricao.ts`). A chave desse programa é lida neste computador e não chega ao navegador. Pedidos de outro site ou de um telefone sem autorização são recusados. Quem usa esse caminho é você, na tela: a Cortana continua entrando só pelas ferramentas dela, com as confirmações de sempre.

**O agente que lê as refeições** (`nutricionista.ts`): `POST /nutricao/agente`, com `texto`, `data` e `refeicao`, pede a um Claude separado que escolha os alimentos e as quantidades, e cria a ficha. Ele recebe só a frase e a lista de alimentos, não tem ferramentas e não vê a conversa. As instruções, a conferência, as contas e o histórico ficam na Nutrição ([como funciona](../meal-planner/docs/PASSAGEM_NUTRICAO.md)). Se ele falhar ou passar de 60 segundos, a Nutrição lê por regras e a tela avisa. O mesmo agente lê o que você conta à Cortana (`log_food`), que só cria a ficha: aprovar é na tela da Nutrição. Para trocar o modelo, defina `CORTANA_MODELO_NUTRICAO` no serviço.

## Saúde na tela

**O painel está desligado** (`SAUDE_NA_TELA`, em `frontend/src/motor/saude.ts`). As rotas e os dados continuam; saem o menu, os comandos, o setor no mapa dos Agentes e os avisos abaixo, trocados por um que diz que ele está desativado.

`/motor/saude` devolve os últimos 58 dias já somados: 30 para mostrar e 28 para saber o costume. Até a primeira medida chegar, a origem é `EXEMPLO`, em `saude.ts`, com números inventados, e as regras dela avisam disso. Depois, a origem é `recebidos.ts`, e as regras dizem que ela não vê esses dados: nenhuma ferramenta os lê.

**O caminho das medidas:** relógio, app do relógio (Zepp), Health Connect, app [Life Dashboard](https://github.com/owen282000/life-dashboard-companion-app) (MIT) e Tailscale, até `POST /motor/saude/receber`. O passo a passo está no [LEIA-ME da tela](../frontend/LEIA-ME.md#ligar-o-relógio).

- **Quem pode mandar:** só pela porta de fora, com o endereço e o usuário do Tailscale certos e o corpo assinado (`X-Signature`, HMAC-SHA256) com a chave do QR code. A chave só entrega medidas; não lê nada. O QR code só aparece na tela deste computador, vale 15 minutos, e a chave anterior continua até a nova ser usada.
- **O que é guardado:** batimentos, repouso, variabilidade, oxigênio, respiração, pressão, peso, sono, treinos e o total de passos, por 400 dias. O resto é ignorado. Valor impossível também.
- **Repetição e atraso:** cada registro tem um código, então repetir não duplica. `sequence` diz qual envio é mais novo, e o que foi apagado no telefone sai daqui.
- **Pausa:** "Parar de receber" fica em `relogio.json` e vale depois de um reinício. O envio assinado recebe 403 e nada é guardado; o app o mantém na fila e entrega quando a pausa acaba.
- **Limites:** no app, deixe *Data resolution* em todos os registros: os resumos por período são ignorados. *Daily totals* precisa ficar ligado, porque é dele que vêm os passos.

**Exames** (na tela, a aba Medidas da Nutrição)**:** `/motor/exames` devolve o `exames.json` da pasta de dados, ou `null`. O formato está em `frontend/src/motor/exames.ts`: `medicoes` (uma por data), `laudos` (os itens como no papel), `meta`, `altura` e `retorno`. Arquivo com erro aparece como falha. Nunca ponha um exame de verdade no projeto, nem em teste.

## A ligação com a tela

`/motor/eventos` fica aberta e manda `estado` a cada mudança e `parcial` enquanto a resposta é escrita. Com `?novas`, cada `estado` traz só as mensagens que aquela tela ainda não tem; `manter` diz qual trecho das anteriores continua valendo. `versao` são os arquivos da tela publicada: a página que não os tem se recarrega. Cada mensagem enviada leva um `id`, e repetir o mesmo `id` nunca a duplica.

## Resposta mais rápida

Com a tela aberta, o motor deixa um Claude aberto antes da pergunta (`aberto.ts`). A primeira palavra sai em menos de 1 segundo, em vez de cerca de 4. Ele vale 10 minutos e não abre com menos de 1,2 GB de memória livre. Se falhar, a resposta sai pelo caminho comum.

## Respostas instantâneas

Perguntas simples são respondidas pelo código, na hora, sem o Claude: o dia ("o que eu tenho que fazer hoje?"), a agenda (hoje, amanhã, semana), as tarefas abertas, os vencimentos, a previsão do tempo (hoje, amanhã, semana), a hora e a data. O dia é o mesmo do painel Tarefas, só com o que falta, e a agenda é lida de novo na hora. Só vale se a frase inteira for reconhecida; qualquer palavra a mais vai para o Claude, que recebe essas respostas junto com a mensagem seguinte. Se a leitura falhar, aparece a falha. O número de cada tarefa, que só serve para as ferramentas, não aparece. As frases estão em `instantaneas.ts`. As que mandam na tela, como "abre as tarefas", nem chegam aqui: são do HUD (`frontend/src/motor/comandos.ts`).

## Arquivos anexados

PDF, PNG, JPG, TXT e MD, até 10 MB, um por mensagem. O tipo é conferido pelo conteúdo. Se a sessão do Claude recomeçar (4 horas sem uso, 30 pedidos ou Parar), o arquivo vai de novo enquanto estiver entre as 10 últimas mensagens. Se for ele que derruba a resposta, a cópia é apagada, para não derrubar as próximas; em uma falha da internet ou do plano, ele fica.

## Resumo das 6h15

De segunda a sexta, a partir das 6h15, aparece sozinho na conversa. Se o computador estava desligado ou suspenso, sai quando ele voltar, até o meio-dia. Uma vez por dia; se falhar, tenta até 3 vezes, com 10 minutos de intervalo. O horário está em `resumo.ts`.

## Resumo da semana

Domingo, a partir das 19h, aparece na conversa com a marca "Direto dos seus dados". É montado por código, não chama o Claude e não gasta o plano. Se o computador estava desligado ou suspenso, sai quando ele voltar, até segunda às 12h. Sai uma vez por semana. Se uma parte não puder ser lida, tenta até 3 vezes, com 10 minutos de intervalo, e na última mostra o que leu e o que falhou. O horário está em `SEMANA`, em `resumo.ts`.

## Avisos de lembretes e vencimentos

O motor confere os lembretes a cada 30 segundos e os vencimentos a cada 10 minutos, sem usar IA. O aviso aparece como mensagem na conversa e no sino do HUD, com Concluir, Adiar, Já resolvi e Dispensar.

- Só há aviso com o computador e a Cortana ligados. O que se perdeu sai na volta, marcado como atrasado.
- Um compromisso avisa 15 minutos antes, e um item do plano, quando começa. Um vencimento avisa 2 dias antes e no dia; o que não se repete, também 30 dias antes.
- O aviso que perdeu o sentido sai do sino sozinho: o compromisso acabou, a tarefa foi concluída em outro lugar, a falha passou.
- E-mails importantes sem ler, conferidos a cada 10 minutos, ficam só no sino, sem interromper. Lidos no Gmail, saem do sino. Para ligar, veja [correio/LEIA-ME.md](../correio/LEIA-ME.md).
- Perto do limite do plano do Claude (85%), sai um aviso com a hora em que renova.
- Vencimentos não avisam entre 0h e 6h. Um lembrete sai na hora que você escolheu.
- Se a conferência falhar 3 vezes seguidas, a conversa mostra a falha, uma vez por dia.
- Para o HUD: os não lidos vêm em `avisos`, no estado. O clique vai para `/motor/aviso`, com `id`, `acao` (`lido`, `concluir` ou `adiar`) e `minutos`. O clique já é a aprovação.

## Painel Sistema

`/motor/ligacoes` diz como está cada coisa que ela usa: agenda, e-mail, Nutrição, projetos e celular.

O motor roda no Ubuntu, que só enxerga a própria fatia do computador. Por isso, quem mede o computador é o PowerShell do Windows: processador, memória, disco, bateria, rede e os programas que mais ocupam memória. Só lê, a cada 3 segundos, e só com o painel aberto e a aba visível; ao fechar, o PowerShell termina. Os números ficam neste computador e não vão para o Claude. Temperatura e placa de vídeo não aparecem: a primeira costuma exigir administrador, e a segunda pesaria mais.

O que mostrar segue o [Ward](https://github.com/Rudolf-Barbu/Ward) (Java, MIT), sem código copiado.

## Uso pelo celular

**Vem desligado.** Sem o arquivo `remoto.json`, o motor não abre a porta de fora nem cria códigos. O caminho previsto é o Tailscale, uma rede privada só dos seus aparelhos; ainda falta configurá-lo e testar em um telefone real.

- **Autorizar:** no HUD do computador, em **Configurações**, escolha **Autorizar aparelho** e digite o código no telefone. Ele vale 5 minutos, uma vez só, e é cancelado depois de 5 erros.
- **Remover:** na mesma lista. A conexão do aparelho cai na hora. No telefone, **Sair deste aparelho** faz o mesmo. Com 90 dias sem uso, ele precisa de outro código.
- **O que o telefone pode fazer:** tudo o que o HUD faz, inclusive aprovar mudanças e usar a Nutrição. Só não autoriza nem remove outros aparelhos.
- **O que é conferido em cada pedido:** o endereço, o usuário do Tailscale e a chave do aparelho. Sem a chave, só aparece a tela do código. Pelo Funnel, que publica na internet, o usuário não vem, e tudo é recusado. Não ligue o Funnel.
- **`remoto.json`**, na pasta de dados: `{"endereco": "nome.rede.ts.net", "usuario": "sua conta do Tailscale", "porta": 5191}`. O motor continua atendendo só em `127.0.0.1`; quem recebe o telefone é o `tailscale serve`.

## Onde ficam seus dados

Em `~/.local/share/cortana/`, fora do projeto e do GitHub:

| Arquivo | O que é |
|---|---|
| `conversa.json` | A conversa da tela |
| `conversa-*.json` | As anteriores. Dá para procurar, abrir e apagar em Configurações |
| `danificada-*.json` | Só existe se o arquivo da conversa estragar: ele é posto de lado, não apagado |
| `perfil.md` | O que ela sabe de você, uma linha por fato. Pode editar à mão |
| `resumo.json`, `semana.json` | Se o resumo de hoje e o da semana já saíram |
| `roteiro.json`, `projetos.json` | Os planos dos últimos 60 dias; as tarefas abertas do OpenProject na última leitura |
| `anexos/` | Cópia dos arquivos anexados. Some na conversa nova ou depois de 7 dias |
| `aparelhos.json` | Os aparelhos autorizados. Das chaves, só o resumo (SHA-256) |
| `remoto.json` | O endereço do uso pelo celular. Não existe enquanto ele está desligado |
| `saude.db` | As medidas do relógio, em SQLite. Só existe depois da primeira. Apagar: na tela Saúde |
| `exames.json`, `exames/` | Os resultados dos exames e os arquivos originais |
| `relogio.json` | A chave do telefone que manda as medidas, inteira: é com ela que se confere a assinatura |
| `avisos.json` | Os últimos 200 avisos e quais foram lidos |

O Claude Code também guarda uma cópia das conversas em `~/.claude/projects/`, inclusive o conteúdo dos arquivos anexados. Pela documentação, ele apaga as que passam de 30 dias; apagar uma conversa em Configurações apaga também a cópia dela. O que você escreve e o que ela lê (agenda, tarefas) vai para a Anthropic, para gerar a resposta.

## Arquivos

| Arquivo | Papel |
|---|---|
| `servidor.ts` | Tela, mensagens, conversa com o Claude |
| `ferramentas.ts` | O que ela pode fazer; confirmação do Meal Planner |
| `lembretes.ts`, `avisos.ts` | Lembretes e vencimentos pela conversa; os avisos na hora certa |
| `compromissos.ts` | Compromisso novo: confere conflitos e monta o link da Google Agenda |
| `lista.ts`, `telaDoDia.ts` | Mudar a lista de tarefas, pela conversa e pelo painel; o que o painel Tarefas mostra |
| `diaRuim.ts` | Levar para amanhã, em um pedido, o que falta hoje |
| `refeicoes.ts`, `nutricao.ts` | As refeições da Nutrição: ler as do dia e anotar uma; a página dela dentro da tela |
| `nutricionista.ts` | O agente que lê o que você comeu e cria a ficha |
| `saude.ts`, `exames.ts`, `recebidos.ts`, `relogio.ts` | O painel Saúde: os dados de exemplo; os exames, que aparecem na Nutrição; as medidas que chegam do telefone; a chave dele |
| `dia.ts`, `roteiro.ts`, `encaixe.ts` | O dia que vai com a mensagem; o plano do dia; a conta dos horários |
| `correio.ts`, `plano.ts` | E-mails, só de leitura; uso do plano do Claude |
| `aberto.ts` | O Claude aberto antes da pergunta |
| `conversas.ts`, `falhas.ts` | As conversas guardadas; os erros do Claude em português |
| `anexos.ts`, `instantaneas.ts` | Arquivos anexados; perguntas respondidas sem o Claude |
| `sistema.ts` | Dados do computador para o painel Sistema |
| `openproject.ts` | Liga e desliga o OpenProject; lê, cria e muda tarefas nele |
| `aparelhos.ts` | Quem pode usar a Cortana pelo celular |
| `aprovacoes.ts` | Os pedidos com Aprovar e Negar |
| `memoria.ts`, `pesquisa.ts`, `resumo.ts` | Perfil, pesquisa isolada, horário dos resumos |
| `instrucoes.md` | As regras que o Claude recebe |
| `../skills/` | Guias detalhados, lidos quando o assunto aparece |

Mudou um `.ts`? Reinicie o serviço. `instrucoes.md` e `skills/` valem na mensagem seguinte.

## OpenProject

É o programa de verdade ([opf/openproject](https://github.com/opf/openproject), GPL-3.0), separado da Cortana: roda em um contêiner do Podman, e o código dele não entra aqui. Fica em http://localhost:5200, só neste computador.

Ele começa desligado, para poupar memória: usa perto de 2 GB, com limite de 4 GB. Ligue e desligue em **Projetos**, no HUD. Leva cerca de dois minutos. Projetos ficam nele; as tarefas do dia a dia, na lista da Cortana. As duas não se misturam.

Depois de 1 hora sem uso, o motor o desliga, e o painel Projetos diz a hora. Uma aba aberta e esquecida não conta como uso: o motor olha o registro do OpenProject e ignora o que acontece sozinho (a conferência dele a cada 30 segundos, a cópia dos projetos e as notificações da aba). Se o computador dormiu ou o registro não pôde ser lido, ele fica ligado.

```bash
systemctl --user start openproject    # ligar
systemctl --user stop openproject     # desligar; os dados ficam
podman logs --tail 50 openproject     # mensagens, se algo falhar
```

- **Senhas:** `~/openproject/`, fora do GitHub, tem `openproject.env` (configuração e segredo) e `token` (a chave com que a Cortana entra, com os poderes da sua conta; o código não tem nenhuma função de apagar). Para cortar o acesso dela, apague a chave "Cortana" na sua conta do OpenProject.
- **Antes de aprovar:** o próprio OpenProject confere a mudança, e a tela mostra o antes e o depois. Se a tarefa mudar por fora enquanto você decide, nada é gravado.
- **MCP:** o OpenProject tem um servidor MCP, também na edição gratuita. A Cortana usa a API: são 25 ferramentas no MCP, que pesariam em toda mensagem, e ele não cria projetos.
- **Dados:** nos volumes `openproject-pgdata` e `openproject-assets` do Podman. Não os apague: não há cópia.
- **Instalar de novo:** `sudo apt install podman uidmap slirp4netns`; crie `~/openproject/openproject.env` com `SECRET_KEY_BASE` (`openssl rand -hex 64`), `OPENPROJECT_HOST__NAME=localhost:5200`, `OPENPROJECT_HTTPS=false`, `OPENPROJECT_DEFAULT__LANGUAGE=pt-BR` e `OPENPROJECT_WEB_WORKERS=0`; copie `servicos/openproject.container` para `~/.config/containers/systemd/`, rode `systemctl --user daemon-reload`, ligue, crie uma chave de API na sua conta e salve em `~/openproject/token` (`chmod 600`).
- **Versão:** fixa em `openproject.container`. Antes de trocar, leia as notas da versão nova.

## Testar

```bash
cd ~/projeto_cortana/motor
npm test                        # sem IA, dados inventados
npm run comportamento           # 31 perguntas ao Claude, dados inventados; gasta um pouco do plano
npm run comportamento -- 4 11   # só os casos 4 e 11
```

Rode `comportamento` só depois de mudar o modelo, as instruções, os guias ou as ferramentas. Referência de 24/12/2026: 30 de 31 na rodada inteira, e a que falhou ("fechar o dia") passou depois de acertar as instruções. Equivalente a US$ 0,42 em preço de API, dentro do plano.

## Instalar de novo

```bash
cd ~/projeto_cortana/motor && npm install
mkdir -p ~/.config/systemd/user && cp servicos/cortana.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable cortana
cd ../frontend && npm install && npm start
```

## Problemas comuns

| Aparece | O que fazer |
|---|---|
| "Conexão perdida. Tentando de novo" | Veja `systemctl --user status cortana`. A tela volta sozinha |
| A página não abre | O WSL está fechado: abra um terminal do Ubuntu. Para ele não fechar sozinho, veja "Ubuntu sempre ligado" |
| 5173 não responde certo, mas 5190 sim | Outro programa usa a porta 5173. Feche-o; a Cortana assume em 5 segundos |
| "Não consegui responder: estou sem internet" | Ela desiste em uns 10 segundos. Tarefas e vencimentos continuam funcionando. Quando a rede voltar, use **Tentar de novo** |
| "Não consegui responder: o login do Claude venceu" | No terminal do Ubuntu, rode `claude auth login` |
| "Não consegui responder: o limite do seu plano acabou" | Espere a hora que ela mostra e use **Tentar de novo** |

## Ubuntu sempre ligado

O WSL fecha o Ubuntu segundos depois que o último terminal é fechado, e a Cortana para junto. Duas coisas no Windows evitam isso:

- **Atalho na pasta Inicializar** (`Win+R`, `shell:startup`), "Ubuntu em segundo plano (Cortana)". Ao entrar no Windows, roda sem janela `conhost.exe --headless wsl.exe -d Ubuntu-24.04 --exec sleep infinity`, que mantém o Ubuntu aberto.
- **`.wslconfig`**, na pasta do usuário do Windows: `instanceIdleTimeout=-1` em `[general]` e `vmIdleTimeout=-1` em `[wsl2]`. Só vale depois que o WSL inteiro reinicia.

Para desfazer, apague o atalho e essas duas linhas. Nada disso impede o notebook de suspender. Para o resumo sair às 6h15, ele precisa passar a noite na tomada. Duas opções de energia do Windows, só para a tomada, evitam a suspensão:

- Inatividade: `powercfg /change standby-timeout-ac 0` (para voltar a 3 horas, `180`).
- Tampa fechada: `powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0` e depois `powercfg /setactive SCHEME_CURRENT` (para voltar a suspender, `1` no lugar do `0`).

Na bateria, ele continua suspendendo.

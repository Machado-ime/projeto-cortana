# O motor da Cortana

O programa que recebe suas mensagens no HUD, chama o Claude e executa o que a Cortana pode fazer. Usa o Agent SDK do Claude com o login do seu plano Pro, sem chave de API. Só atende neste computador.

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
| Agenda (hoje, amanhã, 7 ou 31 dias), lista de tarefas, lembretes, concluídas, vencimentos, dados da manhã | não |
| Notícias | só marca o que você já viu |
| Pesquisa na web | não |
| Compromisso novo: cartão com os conflitos e o botão **Abrir na Google Agenda** | não; quem salva é você, na página do Google |
| Adicionar, concluir e reabrir tarefa; marcar, adiar e tirar lembrete; adicionar e remover vencimento; guardar e esquecer memória | sim, depois de **Aprovar** |
| Meal Planner | mudanças importantes, depois de **Aprovar** |

Ela não tem terminal, navegador nem acesso livre aos arquivos.

## Como as travas funcionam

- **Aprovação:** quem segura a mudança é este código, não o modelo. A tela mostra o texto exato que vai ser gravado. Sem resposta em 10 minutos, vale "não".
- **Resumo automático:** só pode ler. Qualquer mudança é recusada, porque você não está lá para aprovar.
- **Pesquisa:** é feita por um ajudante separado, que só vê a pergunta. Ele não tem acesso à agenda, às tarefas nem ao perfil, e não abre endereços da sua rede.
- **Outros sites:** pedidos que não venham da própria tela são recusados.
- **Ferramenta inesperada:** se aparecer uma que não é nossa, a resposta para.

O limite: um programa malicioso já rodando no seu usuário teria o mesmo acesso que você.

## Resumo das 6h15

De segunda a sexta, a partir das 6h15, aparece sozinho na conversa. Se o computador estava desligado ou suspenso, sai quando ele voltar, até o meio-dia. Uma vez por dia; se falhar, tenta até 3 vezes, com 10 minutos de intervalo. O horário está em `resumo.ts`.

## Avisos de lembretes e vencimentos

O motor confere os lembretes a cada 30 segundos e os vencimentos a cada 10 minutos, sem usar IA. O aviso aparece como mensagem na conversa e no sino do HUD, com Concluir, Adiar e Dispensar.

- Só há aviso com o computador e a Cortana ligados. O que se perdeu sai na volta, marcado como atrasado.
- Vencimentos não avisam entre 0h e 6h. Um lembrete sai na hora que você escolheu.
- Se a conferência falhar 3 vezes seguidas, a conversa mostra a falha, uma vez por dia.
- Para o HUD: os não lidos vêm em `avisos`, no estado. O clique vai para `/motor/aviso`, com `id`, `acao` (`lido`, `concluir` ou `adiar`) e `minutos`. O clique já é a aprovação.

## Onde ficam seus dados

Em `~/.local/share/cortana/`, fora do projeto e do GitHub:

| Arquivo | O que é |
|---|---|
| `conversa.json` | A conversa da tela. "Nova conversa" guarda a antiga com a data no nome |
| `perfil.md` | O que ela sabe de você, uma linha por fato. Pode editar à mão |
| `resumo.json` | Se o resumo de hoje já saiu |
| `avisos.json` | Os últimos 200 avisos e quais foram lidos |

O Claude Code também guarda uma cópia das conversas em `~/.claude/projects/`. O que você escreve e o que ela lê (agenda, tarefas) vai para a Anthropic, para gerar a resposta.

## Arquivos

| Arquivo | Papel |
|---|---|
| `servidor.ts` | Tela, mensagens, conversa com o Claude |
| `ferramentas.ts` | O que ela pode fazer; confirmação do Meal Planner |
| `lembretes.ts`, `avisos.ts` | Lembretes e vencimentos pela conversa; os avisos na hora certa |
| `compromissos.ts` | Compromisso novo: confere conflitos e monta o link da Google Agenda |
| `aprovacoes.ts` | Os pedidos com Aprovar e Negar |
| `memoria.ts`, `pesquisa.ts`, `resumo.ts` | Perfil, pesquisa isolada, horário do resumo |
| `instrucoes.md` | As regras que o Claude recebe |
| `../skills/` | Guias detalhados, lidos quando o assunto aparece |

Mudou um `.ts`? Reinicie o serviço. `instrucoes.md` e `skills/` valem na mensagem seguinte.

## Testar

```bash
cd ~/projeto_cortana/motor
npm test                        # sem IA, dados inventados
npm run comportamento           # 14 perguntas ao Claude, dados inventados; gasta um pouco do plano
npm run comportamento -- 4 11   # só os casos 4 e 11
```

Rode `comportamento` só depois de mudar o modelo, as instruções, os guias ou as ferramentas. Referência de 22/12/2026: 12 de 12, o equivalente a US$ 0,10 em preço de API, dentro do plano.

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
| "Não consegui responder" com aviso de login ou limite | Rode `claude` no terminal e veja se ele pede login ou avisa do limite do plano |

## Ubuntu sempre ligado

O WSL fecha o Ubuntu segundos depois que o último terminal é fechado, e a Cortana para junto. Duas coisas no Windows evitam isso:

- **Atalho na pasta Inicializar** (`Win+R`, `shell:startup`), "Ubuntu em segundo plano (Cortana)". Ao entrar no Windows, roda sem janela `conhost.exe --headless wsl.exe -d Ubuntu-24.04 --exec sleep infinity`, que mantém o Ubuntu aberto.
- **`.wslconfig`**, na pasta do usuário do Windows: `instanceIdleTimeout=-1` em `[general]` e `vmIdleTimeout=-1` em `[wsl2]`. Só vale depois que o WSL inteiro reinicia.

Para desfazer, apague o atalho e essas duas linhas. Nada disso impede o notebook de suspender.

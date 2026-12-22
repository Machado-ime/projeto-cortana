# Passagem: programa de Nutrição

Escrito em 22/12/2026 para quem continuar este trabalho sem ter visto a conversa. O repositório é público: não anote aqui refeições, peso, medidas, preferências nem dados de saúde do Fernando.

**Situação:** só preparação. Nenhum código do programa novo foi escrito e nenhuma pergunta foi feita ao Fernando. O próximo passo é ler os relatórios do Comparador, que ainda não existiam em `relatorios/` quando este arquivo foi escrito.

## O pedido do Fernando

Não fazer do zero: partir de projetos do GitHub que já tenham essas funções.

1. **Registro de alimentos.** É a primeira coisa que deve aparecer. Ele escreve o que comeu e o programa conta proteína, gordura e calorias. Com o tempo, ele cadastra alimentos padrão com os valores já salvos.
2. **Planejador de refeições.** O que pretende comer e cozinhar em cada refeição do dia.
3. **Receitas e mercado.** Um livro de receitas e itens já salvos com seu conteúdo, para registrar e planejar mais rápido, e uma aba Mercado que diz o que comprar com base no planejamento.

A ordem que ele fixou: relatório do Comparador sobre cada projeto; depois, em fases, perguntar como ele quer cada coisa com base nesses projetos; e então gerar o programa completo. Pediu Opus 5.6 com esforço máximo.

Quando ele disser que algo é uma evolução, anotar em [IDEIAS_FUTURAS.md](IDEIAS_FUTURAS.md) e não construir.

## Decisões

| Decisão | De quem |
|---|---|
| As três fases, a ordem e as perguntas antes de cada fase | Fernando |
| Um único branch para o projeto inteiro, separado do `main`: `claude/project-thread-n41x7b`. Commit e push sem perguntar | Fernando |
| Sem backup do projeto Cortana fora do GitHub. Os backups locais do Meal Planner (`data/backups/`) já existiam e continuam | Fernando |
| Estender `meal-planner/`, em vez de criar um segundo programa, com o registro de alimentos como primeira tela | Proposta do Claude, aceita pelo coordenador. O Fernando ainda não foi consultado, e os relatórios podem mudá-la |

Continuam valendo as regras da especificação original do Meal Planner:

- funciona com a Cortana desligada, e a Cortana só entra pela API, via MCP;
- só atende em `127.0.0.1`, com autenticação entre sistemas e sem chave no frontend;
- nada de modelo pago nem API externa obrigatória;
- não inventar preços nem presumir preferências;
- a IA não muda preferências nem restrições sem autorização;
- confirmar antes de alterar dados importantes, e backup antes de mudança estrutural;
- nada de compras automáticas;
- não copiar código nem textos de `HaydenI/openclaw-meal-planner`, que não declara licença.

## O que já existe

`meal-planner/`: Python com FastAPI, SQLite e tela em HTML, CSS e JavaScript sem compilação, em <http://localhost:5180>. Visão geral no [LEIA-ME](../LEIA-ME.md), dados em [DADOS.md](DADOS.md), testes e limitações em [RELATORIO.md](RELATORIO.md).

| Fase | O que dá para aproveitar | O que falta |
|---|---|---|
| 1. Registro | Unidades e conversões (`backend/unidades.py`), histórico, tela, API, backups | Tudo o que é nutriente: não há calorias, proteína nem gordura em lugar nenhum |
| 2. Planejador | Plano semanal com refeições por data e tipo | Planejar à mão alimentos soltos, e não só receitas, e ver os totais do dia |
| 3. Receitas e mercado | Livro de receitas, despensa, lista de compras a partir do plano, preços informados pelo usuário | Nutrientes por porção da receita e itens salvos |

Pontos técnicos que pegam quem chega agora:

- **Banco:** está em `VERSAO = 1`, e `Banco._preparar` só sabe criar do zero. A primeira mudança de tabelas exige escrever a migração de 1 para 2, com backup antes. `restaurar` também aceita backup de versão antiga sem migrá-lo.
- **Cortana:** as 22 ferramentas de `ponte_mcp/servidor.py` são usadas pelo `motor/`, que as reconhece pelo prefixo `mcp__meal-planner__`. Avisar o coordenador antes de mudar nome ou comportamento. O plano é só acrescentar ferramentas.
- **Restrições:** `backend/restricoes.py` classifica pedidos sobre calorias, gordura, colesterol e doenças como não verificáveis por código. Rever quando houver nutrientes.
- **Testes:** `./meal-planner.sh testar` (74 passaram em 22/12/2026). Fora do script, rodar com `env -u PYTHONPATH`, porque o ROS interfere.
- **Dados reais:** não ler nem alterar `data/`. Para testar, apontar `MEAL_PLANNER_DADOS`, `MEAL_PLANNER_SEGREDOS` e `MEAL_PLANNER_PORTA` para outro lugar.
- **Memória:** o WSL tem 10 GB. O modelo `gemma4:e2b` ocupa cerca de 4 GB enquanto gera. Não rodar junto com testes de voz.
- **Outras conversas usam a mesma pasta.** "Voz" é a única que edita `frontend/` da raiz. Adicionar arquivos ao commit pelo nome.
- **OpenClaw saiu.** Alguns textos do Meal Planner ainda o citam (`ponte_mcp/servidor.py`, `.claude/agents/alimentacao.md`, documentos) e precisam ser atualizados.

## Licenças e dados

Os quatro projetos estão em `referencias/` (fora do Git). Licenças lidas nos arquivos `LICENSE`:

| Projeto | Licença |
|---|---|
| nutritrace | AGPL-3.0 |
| schautrack | AGPL-3.0 |
| openNutrition | AGPL-3.0 |
| OpenNutriTracker | GPL-3.0 |

O repositório do Cortana é MIT. Copiar código deles põe a parte que o recebe sob a licença deles. Adaptar a ideia, escrevendo o código, não. É uma escolha do Fernando se valer a pena copiar algo.

Fontes de valores nutricionais, por pesquisa rápida em 22/12/2026, a confirmar antes de usar:

- **TACO (UNICAMP):** a publicação permite reprodução citando a fonte. Falta achar um arquivo de dados confiável e conferi-lo com a publicação. É a candidata para alimentos brasileiros sem internet.
- **TBCA (USP):** consulta livre, mas uso da base em outra ferramenta exige licença paga, segundo o Jornal da USP. Evitar.
- **Open Food Facts:** produtos industrializados por código de barras, licença ODbL, limite de consultas. Só como opção, porque nenhuma API externa pode ser obrigatória. Cobertura no Brasil não verificada.
- **USDA FoodData Central:** domínio público, segundo o nutritrace. Nomes em inglês; a consulta pela API pede chave.

## Plano

1. Ler os relatórios do Comparador. Foi pedido a ele que cobrisse, em cada projeto: licença e arquivos que valem copiar, fonte dos alimentos, passo a passo do registro, totais e metas do dia, e cálculo da receita por porção.
2. **Fase 1:** perguntar, construir, testar e entregar para o Fernando usar. Começa pela migração do banco e pela tabela de alimentos.
3. **Fase 2:** o mesmo, com o plano do dia usando os alimentos da fase 1. Planejar e registrar devem usar o mesmo cadastro, para "comi o planejado" ser um toque.
4. **Fase 3:** nutrientes por porção nas receitas, itens salvos e a aba Mercado a partir do planejamento.
5. Em cada fase: ferramentas novas para a Cortana, avisadas antes ao coordenador, documentos atualizados, commit no branch único.

As contas são sempre código. Se a IA ajudar a entender "comi dois ovos e um pão", ela só identifica alimento e quantidade; os valores vêm da tabela ou do que o Fernando cadastrou, e ele vê antes de gravar. Alimento sem valor conhecido aparece como "sem valor", nunca com um número inventado.

## Perguntas em aberto para o Fernando

Ajustar depois dos relatórios, mostrando como os projetos resolvem cada uma. Fazer as de uma fase por vez, com uma recomendação em cada.

**Fase 1**
1. Como quer registrar: buscar o alimento e informar a quantidade, escrever uma frase livre, ou os dois?
2. Em gramas, em medidas caseiras (colher, concha, unidade), ou os dois?
3. Além de proteína, gordura e calorias, quer carboidrato e fibra?
4. Quer metas por dia? Se sim, ele informa os números.
5. O registro é separado por refeição (café, almoço, jantar, lanche) ou uma lista só do dia?
6. Pode consultar o Open Food Facts na internet para produtos de marca, ou tudo sem internet?
7. Vai usar só no computador ou também no celular? Hoje o programa só abre no computador, e mudar isso mexe na segurança.
8. Se valer copiar código, aceita que a parte de Nutrição fique sob AGPL-3.0?

**Fase 2**
1. Planeja o dia, a semana, ou os dois?
2. Quais refeições fazem parte do dia dele?
3. O planejado vira registro com um toque ou sozinho?
4. Quer manter as sugestões da IA local, que levam alguns minutos, ou só planejamento manual?

**Fase 3**
1. O que é um "item salvo": um alimento com seus valores, uma combinação pronta (por exemplo, um café da manhã), ou os dois?
2. A aba Mercado desconta o que já há na despensa, ou ele não quer manter uma despensa?
3. Para quantos dias a lista é feita, e ela deve mostrar preço?

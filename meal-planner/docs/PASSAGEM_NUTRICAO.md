# Passagem: programa de Nutrição

Atualizado em 26/12/2026, para quem continuar este trabalho sem ter visto a conversa. O repositório é público: não anote aqui refeições, peso, medidas, preferências nem dados de saúde do Fernando.

**Situação:** a fase 1 (registro de alimentos) está pronta, para o Fernando usar e comentar: em **Nutrição**, no menu da Cortana, ou em <http://localhost:5180>. As fases 2 e 3 não começaram: cada uma começa por perguntas a ele.

## O pedido do Fernando

Não fazer do zero: partir de projetos do GitHub que já tenham essas funções.

1. **Registro de alimentos.** É a primeira coisa que deve aparecer. Ele escreve o que comeu e o programa conta proteína, gordura e calorias. Com o tempo, ele cadastra alimentos padrão com os valores já salvos.
2. **Planejador de refeições.** O que pretende comer e cozinhar em cada refeição do dia.
3. **Receitas e mercado.** Um livro de receitas e itens já salvos com seu conteúdo, para registrar e planejar mais rápido, e uma aba Mercado que diz o que comprar com base no planejamento.

A ordem que ele fixou: relatório do Comparador sobre cada projeto (feito, em `relatorios/nutricao-*.md`); depois, em fases, perguntar como ele quer cada coisa com base nesses projetos; e então gerar o programa completo.

Quando ele disser que algo é uma evolução, anotar em [IDEIAS_FUTURAS.md](IDEIAS_FUTURAS.md) e não construir.

## Decisões

| Decisão | De quem |
|---|---|
| As três fases, a ordem e as perguntas antes de cada fase | Fernando |
| Partir do Meal Planner atual, com a tabela TACO | Fernando |
| Registrar por frase e por busca, com uma lista só de alimentos e nutrientes, contando por item ou por quantidade | Fernando |
| Seis refeições: café da manhã, colação, almoço, lanche, jantar e ceia | Fernando |
| Metas opcionais, prontas para receber o plano alimentar que ele vai enviar | Fernando |
| A lista de alimentos não precisa ser completa: ele atualiza com o tempo, e o importante é o sistema | Fernando |
| Um único branch para o projeto inteiro, separado do `main`: `claude/project-thread-n41x7b`. Commit e push sem perguntar | Fernando |
| Sem backup do projeto Cortana fora do GitHub. Os backups locais do Meal Planner (`data/backups/`) continuam | Fernando |
| Carboidrato e fibra também aparecem, menores; 750 alimentos iniciais; óleos com densidade de 0,92 | Claude. Mudar é fácil |

Continuam valendo as regras da especificação original do Meal Planner:

- funciona com a Cortana desligada, e a Cortana só entra pela API, via MCP;
- só atende em `127.0.0.1`, com autenticação entre sistemas e sem chave no frontend;
- nada de modelo pago nem API externa obrigatória;
- não inventar preços nem nutrientes, nem presumir preferências;
- a IA não muda preferências, restrições nem metas sem autorização;
- confirmar antes de alterar dados importantes, e backup antes de mudança estrutural;
- nada de compras automáticas;
- não copiar código nem textos de `HaydenI/openclaw-meal-planner`, que não declara licença.

## Como a fase 1 funciona

Visão geral no [LEIA-ME](../LEIA-ME.md), dados em [DADOS.md](DADOS.md), origem dos valores em [FONTES.md](FONTES.md), testes e limitações em [RELATORIO.md](RELATORIO.md).

- **Fichas** (27/12/2026, pedido do Fernando), em `backend/fichas.py` e `frontend/fichas.js`. Toda refeição escrita, ditada ou dita à Cortana vira uma ficha com nome, e só entra em `registros` quando ele confirma. O banco guarda `aguardando`, `aprovada` ou `excluida`; a cor sai dos itens. **Amarela:** espera a confirmação e o dia não passou. **Laranja:** espera e o dia já passou. **Verde:** confirmada (no banco, `aprovada`). As cores são de 29/12/2026, pedido dele; saem da data e do dia do registro (`hoje()`, que vira às 4h), sem nada gravado. Só a tela cria ficha em dia que ainda vem, e ela não pode ser confirmada antes do dia (`_dia(..., futuro=True)`). **Vermelha:** há alimento sem cadastro; não dá para confirmar, e **Recarregar** procura de novo pelo nome que ele disse. Só a tela confirma, muda, reabre ou exclui; a chave da Cortana apenas cria. O **+** de Receitas e **Adicionar**, na janela de um alimento, criam a ficha por `POST /api/fichas/adicionar`. Os rápidos e **Repetir** também criam ficha. Só o painel Tarefas ainda grava direto. O que não tem ficha aparece em verde como "Registro direto", e `POST /api/registro/reabrir` dá uma ficha a ele.
- **Sem calorias nem nutrientes** (29/12/2026, pedido do Fernando: "tira a contagem de calorias e outros nutrientes"). Saíram da tela, do painel Tarefas e das ferramentas da Cortana os valores, os totais e as metas. Um alimento agora se cadastra só com o nome. O banco não mudou: os valores já guardados ficam, cada registro ainda leva uma cópia deles, e as contas de `nutricao.py`, `/api/metas` e `/api/receitas/{id}/nutrientes` continuam no código, sem uso na tela. O planejador também nasce sem isso. Para voltar atrás, a tela e a ponte antigas estão no commit `5b9a5d7`.
- **Alimentos, despensa, reservas e compras** (29/12/2026, pedido do Fernando), em `backend/estoque.py` e `frontend/despensa.js`. Banco na versão 8.
  - **Alimento simples:** tabela `comidas`, só o nome e uma `chave` única. Nasce dos ingredientes, da despensa e das compras. A foto usa o código `comida:ID`. Receita sem ingredientes ou em Prontos é ela mesma um alimento (`receita:ID`, 1 un = a receita inteira). A setinha aparece quando a busca acha o nome na lista antiga com certeza.
  - **A reserva não é gravada:** sai, a cada leitura, das fichas que esperam confirmação e têm data de hoje em diante, da mais próxima para a mais distante. Mudar, excluir ou deixar passar o dia solta sozinho.
  - **Confirmar dá baixa** e guarda em `registros.baixa` o que saiu, para reabrir, excluir ou corrigir devolver a mesma coisa. Registros antigos têm `baixa` nula e nunca mexem na despensa.
  - **Conversão** pelos pesos da lista antiga. Sem saber converter: medida pequena basta existir em casa; as outras vão para Compras com um aviso.
  - **Tabela `compras`:** só o que ele acrescentou à mão e o que já comprou. O que falta para as fichas é calculado.
  - **O planejamento antigo** (`planos`, `listas` e as rotas deles) ficou no código e no banco, sem tela e sem ferramenta da Cortana. `save_meal_plan`, `get_meal_plan`, `generate_shopping_list`, `get_shopping_list` e `mark_shopping_item_purchased` agora usam as fichas e as Compras; `store_purchases` e `register_cooked_meal` só explicam o caminho novo.
- **Calendário da Semana** (29/12/2026, pedido do Fernando), em `frontend/calendario.js`: ontem, hoje e os cinco dias seguintes, com as fichas do Registro resumidas; o clique amplia. `GET /api/calendario`, só para a tela, sai de `Fichas.calendario`. O planejamento antigo (`planos`) saiu da tela no mesmo dia, com a reforma dos alimentos.
- **Fotos no Registro** (29/12/2026, pedido do Fernando): `miniatura`, em `fotos.js`, ao lado do nome nas fichas e no que já está no dia. Só o que tem foto; `GET /api/registro` devolve `foto` em cada item.
- **Repetir o almoço no jantar** (29/12/2026, pedido do Fernando): no jantar ainda vazio, copia o almoço do mesmo dia, inclusive o que ainda espera confirmação. Era isso que ele queria com "repetir o almoço"; o repetir da última vez, abaixo, ficou como apoio quando não há almoço no dia.
- **Repetir almoço e Repetir jantar** (29/12/2026, pedido do Fernando), em `repeticoes`, no `registro.js`: criam uma ficha com o último almoço ou jantar anotado, para a mesma refeição do dia na tela, por `POST /api/registro/repetir`. Só aparecem enquanto aquela refeição está vazia.
- **O agente** (27/12/2026, pedido do Fernando): o Claude lê a frase, com as instruções de `agente/instrucoes.md`. `backend/agente.py` monta o pedido (a frase e até 120 alimentos, com código e medidas), e `motor/nutricionista.ts` chama o modelo, sem ferramentas e sem ver a conversa. A resposta volta para cá, que confere cada código. Se o agente falhar, valem as regras, com um aviso na tela. O modelo muda pela variável `CORTANA_MODELO_NUTRICAO`, no motor.
- **Tudo o que o agente recebe e responde fica guardado** na tabela `interpretacoes`, para um modelo local aprender depois. `GET /api/agente/historico` devolve um JSON por linha: `id`, `date`, `origin`, `model`, versão das instruções, `messages`, `raw_response`, `ms`, `error`, `final` (o que ele aprovou, no mesmo formato da resposta) e `status` (`pending`, `approved`, `corrected`, `discarded`, `error`, `no_card`). Para treinar, use `approved` e `corrected`, com `final` como resposta certa. É dado de saúde: nunca no repositório.
- **As regras** (`backend/frase.py`) leem a frase sem IA: fora da Cortana, em Tarefas, em "o mesmo de" e quando o agente falha. A leitura experimenta as divisões possíveis e fica com a que mais combina com alimentos conhecidos. O que não reconhece vira pergunta.
- **"O mesmo de ontem no almoço"** (26/12/2026) vira os itens daquela refeição, para conferir antes de gravar, com os valores atuais de cada alimento. `Leitor.ler` devolve isso em `copias`, e `Nutricao._copiar` procura a refeição. Sem achar, pergunta. "No café da manhã e no almoço" vira uma cópia para cada refeição, e "sem o feijão" (`sem`, na cópia) tira o item. Vale na tela, em Tarefas e pela Cortana.
- **Refeição que ficou de fora:** em "o mesmo de ontem no almoço e jantar", o leitor só entende o almoço. O jantar vai para `soltas` e vira a pergunta "Faltou: jantar…", que impede de gravar pela metade. O próximo passo natural é entender essa forma direto.
- **O dia vira às 4h** (26/12/2026, escolha do Fernando): `Nutricao.hoje()`, só para o registro. O resto usa `Planner.hoje()`, o do calendário. Na tela, `DIA`. Quem mandar a data do calendário antes das 4h recebe o dia anterior.
- **A busca** (`backend/alimentos.py`) devolve a certeza de cada resultado: certa, provável ou duvidosa. A duvidosa sempre pergunta.
- **O programa aprende** o alimento que ele escolhe para uma palavra. Se a primeira sugestão já era certa, só muda depois que a escolha se repete.
- **Cada registro guarda uma cópia dos valores.** Mudar um alimento não muda o passado, a não ser que ele peça.
- **Valor que falta nunca vira zero,** nem nas contas que ficaram sem tela.
- **Receitas** entram na busca, por porção. A fase 3 parte daí.
- **Sem a aba Alimentos** (29/12/2026, pedido do Fernando: tirar da plataforma e guardar a lista para um possível uso futuro). Saíram a aba, **Procurar alimento** e os básicos do formulário de receita. Nada foi apagado: `alimentos`, `basicos`, `medidas` e `favoritos` continuam no banco, as rotas também, e a leitura da frase usa tudo. A tela antiga está em `frontend/alimentos.js`, função `alimentos`, no commit `92a936f`. Sem cadastro, a ficha vermelha oferece **Cadastrar**, **Procurar** e **Tirar**.
- **Alimentos básicos** (23/12/2026, pedido do Fernando): desde 27/12/2026, no alto da aba **Alimentos**, que saiu em 29/12/2026. A tabela `basicos` guarda só os códigos, então nada se repete na busca.
- **Cartões** (26/12/2026, pedido do Fernando, com modelo aprovado por ele): a aba **Receitas**, em `frontend/cartoes.js`. Junta as fichas de receita e os **prontos** (alimentos próprios que não estão nos básicos). Desde 29/12/2026, o filtro é pelas categorias das fichas. `GET /api/cartoes` devolve os dois grupos. Desde 29/12/2026, o **+** escolhe o dia e cria uma ficha. O **+** já vem com a refeição da hora, calculada ao abrir (`refeicaoAgora`), pelos `HORARIOS` do servidor. Na montagem, Enter na quantidade vai para o próximo ingrediente e não salva.
- **Sem as abas Preferências e Sugestões** (27/12/2026, pedido do Fernando). As preferências e restrições saíram só da tela: continuam no banco e na API, e as restrições ainda valem no planejamento e na lista de mercado. O código das duas telas está no commit `e96b3cc`.
- **Sem o Cozinheiro** (28/12/2026, pedido do Fernando: "exclua totalmente"). Era a IA local que inventava refeições e receitas. Saíram o código (`ia.py`, `ideias.py`, `trabalhos.py`), as rotas, as tabelas `propostas` e `trabalhos`, e as ferramentas `generate_meal_options`, `write_recipes`, `generate_weekly_plan` e `get_generation`. `save_meal_plan` agora só aceita receitas salvas. O código antigo está no commit `0aec079`. O Ollama e o modelo continuam no computador, porque o OpenJarvis usa os dois.
- **Ingredientes e modo de preparo** (29/12/2026, pedido do Fernando). Os dois já existiam no banco; na tela, o preparo ficava em uma parte fechada. Agora são as duas partes principais da receita, ao montar e ao abrir. O modo de preparo tem um campo por passo (`modoDePreparo`, em `cartoes.js`), e um ingrediente pode ser só escrito, com quantidade e unidade. O modo de preparo continua opcional.
- **Receitas como fichas** (29/12/2026, pedido do Fernando, com um modelo dele). Banco na versão 7: `categoria`, `rendimento`, `tempo`, `dicas`, `foto_alt` e a tabela `comentarios`; `preparo_min` e `cozimento_min` viraram o texto de `tempo`. Só nome e categoria são obrigatórios. O número REC vem do `id`, que não se repete porque excluir só arquiva. Correções feitas no modelo:
  - `porcoes`, usado nas contas, sai do texto do rendimento: "2 a 3 porções" vale 2; "1 garrafa" vale 1 porção.
  - Ingrediente sem `quantidade` é "a gosto"; `ate` guarda o fim da faixa. A lista de mercado usa o maior número e põe "a gosto" sem quantidade. A ordem e os repetidos ficam como foram escritos.
  - A foto é guardada no programa, e não por caminho ou URL: o telefone não abre um caminho do computador, e a página bloqueia imagens de fora.
  - A receita de exemplo tinha dicas, que o modelo não previa: viraram uma parte opcional.
  - Receita sem ingredientes fica com os nutrientes como falta, nunca zero.
- **Guia de receita** (29/12/2026, pedido do Fernando): `frontend/guia-receita.md`, copiado por **Copiar guia**. Repete as categorias, as unidades, as refeições e os limites do servidor; `test_receitas.py` avisa se mudarem. A tela ainda não lê a ficha pronta.
- **Ingrediente escolhido:** na receita, cada ingrediente guarda `codigo`, `medida` e `vezes`, além do peso. Ele usa sempre aquele alimento, sem busca por nome. Os ingredientes escritos (da IA, da Cortana ou antigos) continuam pela busca. Uma receita não entra em outra.
- **Fotos:** tabela `fotos`, uma por código, JPG ou PNG de até 800 kB. A tela reduz antes de enviar (`frontend/fotos.js`), com prévia em `<canvas>`, porque a Cortana bloqueia imagens `blob:` e `data:`.
- **Cortana:** `log_food`, `add_food`, `get_food_log` e `search_foods`, em `ponte_mcp/servidor.py`.

## O que pega quem chega agora

- **Banco:** `VERSAO = 8`. **Voltar da 8 para a 7:** restaure o backup `antes-da-versao-8`, com o código de `2e7d192`. Para mudar tabelas, acrescente um passo em `MIGRACOES` (`backend/banco.py`). O backup antes da mudança é automático, e restaurar um backup antigo também converte. **Voltar da 6 para a 5:** restaure o backup `antes-da-versao-6`, com o código de `0aec079`; o que foi anotado depois dele se perde. **Da 5 para a 4 sem perder registros:** com o serviço parado, código de `f921d79` e, no banco, `ALTER TABLE registros DROP COLUMN ficha; DROP TABLE fichas; DROP TABLE interpretacoes; PRAGMA user_version = 4;`. Perdem-se as fichas que ainda não foram aprovadas e o histórico do agente. **Da 4 para a 3:** com o serviço parado, código de `a42e8a8` e, no banco, `DROP TABLE fotos; PRAGMA user_version = 3;`. Só as fotos se perdem. Os dois testados com dados inventados.
- **Cortana:** as ferramentas são usadas pelo `motor/` pelo prefixo `mcp__meal-planner__`. Avisar o coordenador antes de mudar nome ou comportamento. O motor só segura `confirm_change`: toda ferramenta nova que grave precisa passar por `precisa_confirmar`. A exceção é `log_food`, que desde 27/12/2026 só cria a ficha: a aprovação é na tela da Nutrição.
- **A pasta está no ar.** Os arquivos de `frontend/` e a ponte valem assim que são salvos; o backend, só depois de `./meal-planner.sh reiniciar`. Trabalhe em uma cópia e traga tudo junto.
- **Dentro da Cortana** (26/12/2026, pedido do Fernando): a mesma página abre no centro da tela dela, em `/nutricao/`, um caminho do `motor/` (`nutricao.ts`). Por isso os endereços em `frontend/` nunca começam com `/`, e as cores e os botões são os de `frontend/src/estilo.css`, da raiz: mudou lá, mude aqui. A classe `dentro` muda só a disposição. Confira sempre dos dois jeitos.
- **Lista de alimentos:** `backend/dados/alimentos.json` é editado à mão. Os testes conferem se cada valor faz sentido.
- **Restrições:** `backend/restricoes.py` ainda trata pedidos sobre calorias e gordura como não verificáveis.
- **Testes:** `./meal-planner.sh testar`. Fora do script, rodar com `env -u PYTHONPATH`, porque o ROS interfere.
- **Dados reais:** não ler nem alterar `data/`. Para testar, apontar `MEAL_PLANNER_DADOS`, `MEAL_PLANNER_SEGREDOS` e `MEAL_PLANNER_PORTA` para outro lugar. Não use as portas 5197 a 5199: os testes do `motor/` precisam delas.
- **Outras conversas usam a mesma pasta.** "Voz" é a única que edita `frontend/` da raiz. Adicionar arquivos ao commit pelo nome.

## Licenças

Os quatro projetos estudados (nutritrace, schautrack, openNutrition: AGPL-3.0; OpenNutriTracker: GPL-3.0) estão em `referencias/`, fora do Git. O repositório do Cortana é MIT: usamos as ideias, com código próprio. Copiar código deles poria a parte que o recebe sob a licença deles.

Não usar a TBCA (USP): o site proíbe reproduzir a base. O pacote `macros-api` contém 5.668 alimentos dela.

## Próximas perguntas ao Fernando

Uma fase por vez, com uma recomendação em cada pergunta.

**Fase 2, planejador**
1. Planeja o dia, a semana, ou os dois?
2. O planejado vira registro com um toque ("comi isto") ou sozinho? Recomendação: um toque. No openNutrition, o planejado conta como comido quando a data chega, e o total fica errado.
3. Planeja só com receitas ou também com alimentos soltos? Recomendação: os dois.
4. ~~Quer manter as sugestões da IA local?~~ Respondido: não. Saíram da tela em 27/12/2026 e do programa em 28/12/2026.

**Fase 3, receitas e mercado**
1. ~~O que é um "item salvo"?~~ Respondido em 26/12/2026: os dois, na área Alimentos.
2. A aba Mercado desconta o que já há na despensa, ou ele não quer manter uma despensa?
3. Para quantos dias a lista é feita, e ela deve mostrar preço?

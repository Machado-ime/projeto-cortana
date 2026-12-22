# De onde vêm os valores dos alimentos

A lista inicial está em `backend/dados/alimentos.json`: 750 alimentos, 515 deles com medidas caseiras. Ela não pretende ser completa. O que faltar entra pela tela, em **Alimentos > Cadastrar alimento**.

| Fonte | O que veio dela | Uso permitido |
|---|---|---|
| **TACO**, Tabela Brasileira de Composição de Alimentos, 4ª edição, NEPA/UNICAMP, 2011 | Nutrientes da maior parte dos alimentos (códigos `taco:`) | "É permitida a reprodução parcial ou total desta obra, desde que citada a fonte." |
| **IBGE**, Pesquisa de Orçamentos Familiares 2008-2009, Tabelas de Composição Nutricional dos Alimentos Consumidos no Brasil | Nutrientes do que a TACO não tem (códigos `ibge:`) | "Todos os arquivos aqui disponíveis são públicos", na pasta de download do IBGE |
| **IBGE**, Pesquisa de Orçamentos Familiares 2008-2009, Tabela de Medidas Referidas para os Alimentos Consumidos no Brasil | Peso das medidas caseiras (colher, concha, fatia, unidade) | O mesmo |

Os arquivos de dados foram lidos do projeto [brolesi/taco](https://github.com/brolesi/taco) (código MIT, Copyright 2026 Fabio Fogliarini Brolesi). As 597 linhas da TACO foram comparadas com o PDF original: iguais.

Não usamos a TBCA (USP): o site dela proíbe reproduzir a base.

## Regras aplicadas

- **Arredondamento** como no PDF da TACO: calorias sem casa decimal, o resto com uma.
- **TACO:** `NA` (não aplicável) e `Tr` (traço) contam como zero. `*` e em branco são valor desconhecido.
- **IBGE:** o traço vira zero só quando as calorias já são explicadas pelos outros nutrientes. Na fibra, só em carnes, ovos, leites e óleos. Nos outros casos, fica como desconhecido.
- **Valor desconhecido** aparece como "sem valor". O total que depende dele aparece como "pelo menos".
- **Medidas:** 1 colher de óleo do IBGE são 8 g. Se a sua for outra, guarde a sua medida no alimento.

## O que é aproximado

- **Alimentos do IBGE com valores de outro alimento.** O IBGE usou parecidos quando não havia análise própria: o queijo coalho usa Monterey Jack, a granola usa muesli, a esfirra usa empanada. A tela mostra isso ao abrir o alimento ("O IBGE usou os valores de...").
- **Bebidas e leites em ml:** 1 ml conta como 1 g, a convenção do próprio IBGE.
- **Óleos em ml:** 1 ml conta como 0,92 g. É uma densidade aproximada, escolhida aqui, e não vem da TACO nem do IBGE.
- **Medidas caseiras:** cerca de 250 vêm de utensílios genéricos ou de alimentos parecidos do IBGE. O prato, a concha e a fatia da sua casa podem ser bem diferentes.
- **"Vinho"** usa o valor do vinho tinto. **"Água"** é um item próprio, com zero em tudo.
- **Receitas:** colher de sopa, colher de chá e xícara são de medida (15, 5 e 240 ml). Um ingrediente cru sem peso por unidade usa o peso da versão cozida, e a tela avisa. Temperos sem dados, como louro e orégano, não entram na conta.

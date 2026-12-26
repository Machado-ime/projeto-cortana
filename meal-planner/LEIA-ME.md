# Nutrição (Meal Planner)

Registro do que você come, alimentos com nutrientes, metas, planejamento, receitas, despensa e lista de mercado. Tem tela, API, dados e IA local próprios e funciona sem a Cortana. As regras do planejamento vêm do projeto [openclaw-meal-planner](https://github.com/HaydenI/openclaw-meal-planner), reescritas do zero, porque ele não declara licença.

**Onde abre:** em **Nutrição**, no menu da Cortana, neste computador ou no telefone autorizado. Sem a Cortana, em <http://localhost:5180>, só neste computador.

## Registrar o que comeu

É a primeira tela. Escreva como falaria e aperte Enter:

> 2 ovos e 1 pão francês com manteiga

O programa mostra o alimento, a quantidade e os nutrientes de cada item antes de gravar. Se algo não estiver claro, ele pergunta; nunca chuta em silêncio.

- **Só o nome** ("banana") também serve: ele sugere a quantidade e você confere.
- **Refeição e dia na frase** funcionam: "ontem no jantar 1 fatia de pizza".
- **Repetir na frase:** "o mesmo de ontem no almoço", "o mesmo de ontem no café da manhã e no almoço", "jantei o mesmo do almoço" ou "o mesmo de ontem no almoço sem o feijão". Você confere os itens antes de gravar.
- **Depois da meia-noite,** o que você anotar até as 4h ainda conta no dia anterior.
- **Alimento errado?** Troque na lista ao lado do nome. O programa aprende a sua escolha.
- **Medida sua** ("1 concha" que pesa 90 g na sua casa): abra o alimento, em **Alimentos**, e guarde a medida. Ela vale no lugar da medida da tabela.
- **Um toque** repete o que você costuma comer naquela refeição, e **Repetir** copia a refeição de outro dia.
- Clique em um item para corrigir ou tirar. Todo registro tem **Desfazer**.

## Seus alimentos

Já vêm 750 alimentos comuns no Brasil, da tabela TACO e do IBGE. O que faltar, como um whey ou um iogurte de marca, você cadastra em **Alimentos > Cadastrar alimento** com os valores do rótulo. O que o rótulo não traz fica em branco: aparece como "sem valor", nunca como zero.

Em **Receitas > Alimentos** ficam, juntos e com foto, dois tipos de alimento:

- **Pronto:** já vem com a tabela nutricional, como um iogurte. Cadastre em **Novo alimento pronto**.
- **Montada:** uma receita sua. Em **Montar receita**, escolha os alimentos e a quantidade de cada um (3 ovos, 2 fatias de queijo), e o programa soma os valores.

O botão **+** de cada cartão põe o alimento em uma refeição **de hoje**, na quantidade que você disser. Dá para desfazer.

Em **Receitas > Alimentos básicos** ficam os alimentos simples que você mais usa: toque em um para registrar. Eles são os mesmos da tabela, sem cópia. Para incluir outro, use **Adicionar alimento** ou, ao abrir um alimento, **Pôr nos básicos**.

As receitas também entram na busca, por porção. Ao abrir uma receita, dá para ver os nutrientes e a que alimento cada ingrediente foi ligado, e corrigir.

## Metas

Em **Registro > Definir metas**: mínimo e máximo de calorias, proteína, gordura, carboidrato e fibra, para o dia inteiro ou para cada refeição. Cada conjunto de metas vale a partir de um dia, e os dias anteriores continuam com as metas que valiam neles.

## Planejar e comprar

1. Em **Preferências**, escreva suas restrições (ou deixe vazio), marque a confirmação e preencha porções, tempo, orçamento e refeições. Sem essa confirmação, a IA não sugere nada.
2. Em **Despensa**, cadastre o que já tem, com a validade.
3. Em **Sugestões**, peça opções, marque as que quer, veja as receitas e salve o planejamento.
4. Em **Semana**, gere a lista de mercado. Em **Compras**, marque o que comprou e guarde na despensa.
5. Ao cozinhar, use **Já fiz**: os ingredientes saem da despensa.

## Pela Cortana

No HUD, por exemplo: "comi 2 ovos e 1 pão francês no café", "quanto de proteína já comi hoje?", "quantas calorias tem o cuscuz?", "o que está para vencer?", "monte 3 jantares para esta semana".

- Mudanças importantes aparecem na tela, e só são gravadas quando você clica em **Aprovar**.
- Metas, restrições, preferências, preços, correções do registro, backups e exclusões só mudam na tela da Nutrição.
- Tudo o que ela altera aparece em **Preferências > Últimas mudanças**, com a origem "Cortana".

## Ligar e desligar

```bash
cd ~/projeto_cortana/meal-planner
./meal-planner.sh estado      # o que está ligado
./meal-planner.sh ligar
./meal-planner.sh desligar    # desliga também a IA local; os dados ficam
./meal-planner.sh registro    # mensagens do serviço, se algo falhar
./meal-planner.sh instalar    # refaz a instalação (ambiente Python, serviços e modelo)
```

Os dois serviços (`meal-planner` e `ollama`) ligam sozinhos quando o Ubuntu do WSL abre. Se o WSL estiver fechado, a tela não abre: abra um terminal do Ubuntu.

## Como é feito

| Pasta | O que tem |
|---|---|
| `backend/` | Registro, alimentos e metas (`nutricao.py`), busca por nome (`alimentos.py`), leitura da frase (`frase.py`), tabela de alimentos (`dados/alimentos.json`), regras do planejamento (`servico.py`), contas (`unidades.py`), restrições (`restricoes.py`), IA (`ia.py`, `ideias.py`), dados (`banco.py`, `formatos.py`), fila (`trabalhos.py`) e rotas (`api.py`) |
| `frontend/` | A tela, a mesma dentro e fora da Cortana, em HTML, CSS e JavaScript simples, sem etapa de compilação: `registro.js`, `alimentos.js`, o resto em `app.js` e o que é comum em `base.js` |
| `ponte_mcp/` | Servidor MCP: a porta da Cortana. Só fala com a API |
| `servicos/`, `meal-planner.sh` | Serviços do sistema e o comando de ligar e desligar |
| `data/` | Seus dados. Fora do Git |
| `testes/` | `./meal-planner.sh testar` |

Toda conta é feita por código, no servidor. O registro não usa IA: a frase é lida por regras. A IA local só propõe pratos e escreve o modo de preparo.

## Mais

- [Dados e backups](docs/DADOS.md)
- [De onde vêm os valores dos alimentos](docs/FONTES.md)
- [Relatório de testes, fidelidade e limitações](docs/RELATORIO.md)
- [Ideias para o futuro](docs/IDEIAS_FUTURAS.md)

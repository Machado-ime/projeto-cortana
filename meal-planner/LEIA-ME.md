# Nutrição (Meal Planner)

Registro do que você come, receitas, despensa e compras. Tem tela, API e dados próprios e funciona sem a Cortana. Não conta calorias nem nutrientes. Parte das regras vem do projeto [openclaw-meal-planner](https://github.com/HaydenI/openclaw-meal-planner), reescritas do zero, porque ele não declara licença.

**Onde abre:** em **Nutrição**, no menu da Cortana, neste computador ou no telefone autorizado. Sem a Cortana, em <http://localhost:5180>, só neste computador.

## Registrar o que comeu

É a primeira tela. Escreva como falaria e aperte Enter, ou toque em **Ditar**, fale e toque em **Terminar**:

> no café comi 2 ovos e 1 pão francês com manteiga

Cada refeição vira uma **ficha**, com um nome, os alimentos e as quantidades. Uma receita adicionada a um dia também vira ficha. Ela só conta depois que você confirma, no **Registro**:

| Cor | O que quer dizer |
|---|---|
| Amarela | Falta confirmar, e o dia ainda não passou |
| Laranja | Falta confirmar, e o dia já passou. A amarela fica laranja sozinha, às 4h da manhã seguinte |
| Verde | Confirmada. Está no dia |
| Vermelho | Falta cadastrar um alimento, e a ficha diz qual. Cadastre e toque em **Recarregar**: se ele achar, a ficha volta a esperar você confirmar; se não, continua vermelha |

- **Antes de confirmar,** toque em um alimento para mudar a quantidade ou trocar por outro. Também dá para juntar ou tirar um alimento. Tirar o que falta cadastrar também resolve a ficha vermelha.
- **Depois de confirmar,** **Reabrir** faz a ficha voltar a esperar e tira do dia.
- **Dias que ainda vêm** também aceitam fichas: escolha o dia na semana ou no **+** da receita. Só dá para confirmar quando o dia chegar.
- **Quem lê a frase** é um agente de IA, o Claude, quando a tela está dentro da Cortana. Ele só escolhe o alimento e a quantidade. Se ele falhar, ou fora da Cortana, a frase é lida por regras mais simples, e **Ditar** não aparece.

- **Só o nome** ("banana") também serve: a ficha sugere a quantidade e você confere.
- **Refeição e dia na frase** funcionam: "ontem no jantar 1 fatia de pizza".
- **Repetir na frase:** "o mesmo de ontem no almoço", "o mesmo de ontem no café da manhã e no almoço", "jantei o mesmo do almoço" ou "o mesmo de ontem no almoço sem o feijão". Também vira ficha.
- **Depois da meia-noite,** o que você anotar até as 4h ainda conta no dia anterior.
- **Alimento errado?** Toque nele na ficha e escolha outro. O programa aprende a sua escolha.
- **Medida sua** ("1 concha" que pesa 90 g na sua casa): toque no alimento já anotado, depois em **Ver alimento**, e guarde a medida. Ela vale no lugar da medida da tabela.
- **Repetir o almoço no jantar** copia o almoço do mesmo dia, confirmado ou não. Aparece logo abaixo do campo e na linha do jantar, enquanto o jantar está vazio. **Repetir almoço** e **Repetir jantar** copiam o último anotado. O botão mostra o que vai entrar. As outras refeições têm **Repetir** na lista do dia.
- **Um toque** nos alimentos de costume também cria a ficha. Tudo o que entra por esta tela espera você confirmar.
- **Registro direto**, em verde, é o que foi anotado sem ficha: antes de 29/12/2026 ou pelo painel Tarefas. **Reabrir** transforma em ficha.
- Clique em um item já anotado para corrigir ou tirar. Todo registro tem **Desfazer**.

## Seus alimentos

Um alimento é só um nome e uma imagem. Ele nasce sozinho quando você o escreve em uma receita, na despensa ou nas compras. A imagem começa em branco: toque nela, na **Despensa** ou em **Compras**, para escolher uma. Quando o alimento existe na lista antiga, aparece uma **setinha**: toque nela para ver as informações de lá. É o único lugar da tela com calorias e nutrientes.

Uma receita da categoria **Prontos**, como um iogurte, é também um alimento: vai para a despensa e para as compras com o próprio nome.

Para entender o que você escreve ou dita, o programa usa 750 alimentos comuns no Brasil, da tabela TACO e do IBGE. O que faltar no Registro, como um whey ou um iogurte de marca, você cadastra na própria ficha vermelha, em **Cadastrar**. Basta o nome; se quiser, diga também a marca e a medida que você usa (1 pote = 170 g).

Em **Receitas**, cada receita é uma **ficha** com número próprio (REC-0001), em uma de cinco categorias: Proteínas, Legumes, Folhas, Frutas ou Prontos. Em **Nova receita**, só o nome e a categoria são obrigatórios. A ficha pode ter:

- **Só o começo:** nome, categoria, rendimento, tempo e foto. Serve para um produto pronto, como um iogurte.
- **Ingredientes:** escolhidos entre os seus alimentos ou criados na hora, só com o nome. A quantidade pode ser um número, uma faixa (2 a 3) ou "a gosto", e cada um aceita um detalhe, como "picado". As setas mudam a ordem.
- **Modo de preparo:** um campo por passo. Enter abre o próximo, e colar um texto de várias linhas cria um passo para cada.
- **Dicas,** uma por linha.
- **Comentários:** cada um entra com a data e nunca apaga os anteriores.

**Copiar guia** copia um texto que ensina qualquer IA a passar uma receita para o formato da ficha. Cole o guia na IA junto com a receita. A tela ainda não recebe a ficha pronta colada: cole na conversa da Cortana e peça para cadastrar, ou preencha em **Nova receita**.

Dá para buscar pelo nome e filtrar pela categoria. **Excluir** tira a ficha da lista, mas ela fica em **Receitas excluídas** e pode voltar. Os alimentos que você cadastrou aparecem junto, em Prontos.

O botão **+** de cada cartão cria uma ficha no dia e na refeição que você escolher, na quantidade que você disser. Dá para desfazer.

A lista antiga de alimentos não tem mais tela própria. Ela continua guardada, atrás da setinha.

As receitas também entram na busca, por porção. Se quiser anotar uma receita em gramas, abra-a e diga quanto ela pesa pronta.

## Ver a semana

A aba **Semana** é um calendário de sete colunas: ontem, hoje e os cinco dias seguintes. Cada ficha do Registro aparece resumida, com a cor dela. Toque para ampliar: aparecem a foto, os ingredientes, o modo de preparo e, se já der, **Confirmar**. Quando falta algum alimento, a ficha avisa **Falta comprar** e leva a Compras. O nome do dia abre aquele dia no Registro. No celular, arraste para o lado.

## Despensa e compras

1. Em **Despensa**, diga o que você tem em casa, com a quantidade e, se quiser, a validade. **Não tenho em casa** lista os outros alimentos das suas receitas: **Tenho** põe um deles na despensa.
2. Ponha uma receita em hoje ou em um dos próximos dias. Enquanto a ficha espera você confirmar, os alimentos dela ficam em **Reservado**, com a receita e o dia. A ficha mais próxima reserva primeiro.
3. O que faltar aparece em **Compras**, só na quantidade que falta. Marque o que comprou: vai para a despensa, já reservado. Em **Editar** você diz quanto comprou de verdade e o preço. **Acrescentar** põe outra coisa na lista.
4. Quando você confirma a ficha, os alimentos saem da despensa. **Reabrir** ou **Excluir** devolve.

- **Mudar o dia ou excluir** uma ficha solta a reserva.
- **Ficha que passou do dia** sem confirmar não reserva mais. Se você confirmar depois, os alimentos saem da despensa.
- **"A gosto"** só vai para Compras se não houver nada em casa. Medidas pequenas, como colher, pitada, dente e folha, também, quando o programa não sabe converter.
- **Ingrediente opcional** (com "opcional" no detalhe) é reservado se houver em casa, mas não vai para Compras.
- **Medidas que não se comparam** (1 xícara na receita e 1 pacote na despensa): vai para Compras com um aviso para você conferir.
- **Pronto com ingredientes:** se houver um pronto em casa, usa ele. Se não, reserva ou manda comprar os ingredientes.
- **Validade:** o que vence antes do dia da receita não conta para ela.

## Pela Cortana

No HUD, por exemplo: "comi 2 ovos e 1 pão francês no café", "o que eu já comi hoje?", "o que está para vencer?".

- O que você diz que comeu vira ficha, e você confirma na tela da Nutrição.
- As outras mudanças importantes aparecem na conversa, e só são gravadas quando você clica em **Aprovar**.
- Metas, preços, correções do registro e exclusões só mudam na tela da Nutrição.

## Ligar e desligar

```bash
cd ~/projeto_cortana/meal-planner
./meal-planner.sh estado      # o que está ligado
./meal-planner.sh ligar
./meal-planner.sh desligar    # os dados ficam
./meal-planner.sh registro    # mensagens do serviço, se algo falhar
./meal-planner.sh instalar    # refaz a instalação (ambiente Python e serviço)
```

O serviço `meal-planner` liga sozinho quando o Ubuntu do WSL abre. Se o WSL estiver fechado, a tela não abre: abra um terminal do Ubuntu.

## Como é feito

| Pasta | O que tem |
|---|---|
| `agente/instrucoes.md` | O que o agente que lê as refeições recebe |
| `backend/` | Registro e alimentos (`nutricao.py`), fichas (`fichas.py`), pedido e histórico do agente (`agente.py`), busca por nome (`alimentos.py`), leitura da frase (`frase.py`), tabela de alimentos (`dados/alimentos.json`), reservas, despensa e compras (`estoque.py`), receitas e planejamento antigo (`servico.py`), contas (`unidades.py`), restrições (`restricoes.py`), dados (`banco.py`, `formatos.py`) e rotas (`api.py`) |
| `frontend/` | A tela, a mesma dentro e fora da Cortana, em HTML, CSS e JavaScript simples, sem etapa de compilação: `registro.js`, `fichas.js`, `alimentos.js`, `despensa.js`, `calendario.js`, `cartoes.js`, o resto em `app.js` e o que é comum em `base.js` |
| `ponte_mcp/` | Servidor MCP: a porta da Cortana. Só fala com a API |
| `servicos/`, `meal-planner.sh` | Serviços do sistema e o comando de ligar e desligar |
| `data/` | Seus dados. Fora do Git |
| `testes/` | `./meal-planner.sh testar` |

Toda conta é feita por código, no servidor. O agente que lê as refeições só escolhe alimento, medida e quantidade; quem chama ele é a Cortana (`motor/nutricionista.ts`).

## Mais

- [Dados e backups](docs/DADOS.md)
- [De onde vêm os valores dos alimentos](docs/FONTES.md)
- [Relatório de testes, fidelidade e limitações](docs/RELATORIO.md)
- [Ideias para o futuro](docs/IDEIAS_FUTURAS.md)

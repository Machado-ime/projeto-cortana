# Nutrição (Meal Planner)

Registro do que você come, alimentos, planejamento, receitas, despensa e lista de mercado. Tem tela, API e dados próprios e funciona sem a Cortana. Não conta calorias nem nutrientes. As regras do planejamento vêm do projeto [openclaw-meal-planner](https://github.com/HaydenI/openclaw-meal-planner), reescritas do zero, porque ele não declara licença.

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

Já vêm 750 alimentos comuns no Brasil, da tabela TACO e do IBGE. O que faltar, como um whey ou um iogurte de marca, você cadastra na própria ficha vermelha, em **Cadastrar**. Basta o nome; se quiser, diga também a marca e a medida que você usa (1 pote = 170 g).

Em **Receitas**, cada receita é uma **ficha** com número próprio (REC-0001), em uma de cinco categorias: Proteínas, Legumes, Folhas, Frutas ou Prontos. Em **Nova receita**, só o nome e a categoria são obrigatórios. A ficha pode ter:

- **Só o começo:** nome, categoria, rendimento, tempo e foto. Serve para um produto pronto, como um iogurte.
- **Ingredientes:** escolhidos na lista de alimentos ou escritos do seu jeito, com **Usar como escrevi**. A quantidade pode ser um número, uma faixa (2 a 3) ou "a gosto", e cada um aceita um detalhe, como "picado". As setas mudam a ordem.
- **Modo de preparo:** um campo por passo. Enter abre o próximo, e colar um texto de várias linhas cria um passo para cada.
- **Dicas,** uma por linha.
- **Comentários:** cada um entra com a data e nunca apaga os anteriores.

**Copiar guia** copia um texto que ensina qualquer IA a passar uma receita para o formato da ficha. Cole o guia na IA junto com a receita. A tela ainda não recebe a ficha pronta colada: cole na conversa da Cortana e peça para cadastrar, ou preencha em **Nova receita**.

Dá para buscar pelo nome e filtrar pela categoria. **Excluir** tira a ficha da lista, mas ela fica em **Receitas excluídas** e pode voltar. Os alimentos que você cadastrou aparecem junto, em Prontos.

O botão **+** de cada cartão cria uma ficha no dia e na refeição que você escolher, na quantidade que você disser. Dá para desfazer.

A lista de alimentos não aparece em nenhuma tela desde 29/12/2026. Ela continua guardada e é usada por trás, para entender o que você escreve e dita.

As receitas também entram na busca, por porção. Se quiser anotar uma receita em gramas, abra-a e diga quanto ela pesa pronta.

## Ver a semana

A aba **Semana** é um calendário de sete colunas: ontem, hoje e os cinco dias seguintes. Cada ficha do Registro aparece resumida, com a cor dela. Toque para ampliar: aparecem a foto, os ingredientes, o modo de preparo e, se já der, **Confirmar**. O nome do dia abre aquele dia no Registro. No celular, arraste para o lado.

## Planejar e comprar

O planejamento de onde sai a lista de mercado fica no fim da aba **Semana**, recolhido.

1. Em **Despensa**, cadastre o que já tem, com a validade.
2. Em **Semana**, acrescente as receitas de cada dia e gere a lista de mercado. Em **Compras**, marque o que comprou e guarde na despensa.
3. Ao cozinhar, use **Já fiz**: os ingredientes saem da despensa.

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
| `backend/` | Registro e alimentos (`nutricao.py`), fichas (`fichas.py`), pedido e histórico do agente (`agente.py`), busca por nome (`alimentos.py`), leitura da frase (`frase.py`), tabela de alimentos (`dados/alimentos.json`), regras do planejamento (`servico.py`), contas (`unidades.py`), restrições (`restricoes.py`), dados (`banco.py`, `formatos.py`) e rotas (`api.py`) |
| `frontend/` | A tela, a mesma dentro e fora da Cortana, em HTML, CSS e JavaScript simples, sem etapa de compilação: `registro.js`, `fichas.js`, `alimentos.js`, o resto em `app.js` e o que é comum em `base.js` |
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

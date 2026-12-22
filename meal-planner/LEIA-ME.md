# Meal Planner

Aplicação própria de planejamento alimentar: tela, API, dados e IA local. Funciona sem a Cortana e sem o OpenClaw. As regras vêm do projeto [openclaw-meal-planner](https://github.com/HaydenI/openclaw-meal-planner), reescritas do zero, porque ele não declara licença.

**Endereço:** <http://localhost:5180>, ou o botão **Alimentação** no HUD. Só abre neste computador.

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

## Primeiro uso

1. Em **Preferências**, escreva suas restrições (ou deixe vazio), marque a confirmação e preencha porções, tempo, orçamento e refeições. Sem essa confirmação, a IA não sugere nada.
2. Em **Despensa**, cadastre o que já tem, com a validade.
3. Em **Sugestões**, peça opções, marque as que quer, veja as receitas e salve o planejamento.
4. Em **Semana**, gere a lista de mercado. Em **Compras**, marque o que comprou e guarde na despensa.
5. Ao cozinhar, use **Já fiz**: os ingredientes saem da despensa.

## Pela Cortana

Pergunte no HUD, por exemplo: "o que está para vencer?", "quero a receita de frango xadrez para 4", "coloque 12 ovos na despensa", "monte 3 jantares para esta semana".

- Mudanças importantes são mostradas antes, e só são gravadas depois do seu sim.
- Restrições, preferências, preços, backups e exclusões só mudam na tela do Meal Planner.
- Tudo o que ela altera aparece em **Preferências > Últimas mudanças**, com a origem "Cortana".

## Como é feito

| Pasta | O que tem |
|---|---|
| `backend/` | Regras (`servico.py`), contas (`unidades.py`), restrições (`restricoes.py`), IA (`ia.py`, `ideias.py`), dados (`banco.py`, `formatos.py`), fila (`trabalhos.py`) e rotas (`api.py`) |
| `frontend/` | A tela, em HTML, CSS e JavaScript simples, sem etapa de compilação |
| `ponte_mcp/` | Servidor MCP: a porta da Cortana. Só fala com a API |
| `servicos/`, `meal-planner.sh` | Serviços do sistema e o comando de ligar e desligar |
| `data/` | Seus dados. Fora do Git |
| `testes/` | `./meal-planner.sh testar` |

A IA propõe pratos e escreve o modo de preparo. Quantidades somadas, conversões, custos, orçamento, repetição, validade, estoque e restrições são conferidos por código.

## Mais

- [Dados e backups](docs/DADOS.md)
- [Relatório de testes, fidelidade e limitações](docs/RELATORIO.md)

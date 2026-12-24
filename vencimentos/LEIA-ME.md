# Vencimentos

Guarda datas que não podem passar: seguro, documentos, contas. Sem IA, só Python. Os dados ficam em `vencimentos/dados/` (informação pessoal: não publicar). Guarde só o nome e a data, nunca número de documento, apólice ou cartão.

Pela Cortana: "o seguro do carro vence em 14/03/2027" e, depois, "já renovei o seguro". O aviso aparece no sino do HUD, com o botão **Já resolvi**. O que vence nos próximos 7 dias aparece também no painel Tarefas e no resumo da manhã.

## Usar no terminal

A partir da pasta do projeto:

```bash
python3 vencimentos/vencimentos.py adicionar "Seguro do carro" 14/03/2027
python3 vencimentos/vencimentos.py adicionar "Aluguel" 31/01/2027 --repete mensal
python3 vencimentos/vencimentos.py listar
python3 vencimentos/vencimentos.py proximos --dias 14
python3 vencimentos/vencimentos.py resolver 1
python3 vencimentos/vencimentos.py reabrir 1
python3 vencimentos/vencimentos.py remover 1
```

- `--repete` aceita `mensal` ou `anual`. Sem ele, a data vale uma vez.
- Dia 31 em mês curto vira o último dia do mês; 29/02 vira 28/02 nos anos comuns. Para isso, informe a data original: `31/01/2027`, e não `28/02/2027`.
- Um item que se repete pode começar no passado (`29/02/2024`).
- `resolver` quer dizer "já paguei" ou "já renovei". O que se repete volta na próxima data; o único sai da lista no dia seguinte. `reabrir` desfaz.
- O que passou sem ser resolvido continua na lista: por 7 dias, se ele se repete; até você resolver, se é único.

## Quando avisa

- Data única: 30 e 2 dias antes e no dia. Mensal e anual: 2 dias antes e no dia.
- O que já foi resolvido não avisa.
- Com o computador desligado no dia do aviso, ele sai na volta, dizendo quantos dias faltam ou há quantos venceu.

## Como o motor usa

- `avisos` devolve uma lista JSON com `id` (único), `numero`, `chave`, `nome`, `data`, `faltam` e `texto`. Só lê.
- Para cada aviso, na ordem: guardar pelo `id` e só depois rodar `avisado NUMERO CHAVE`. Se cair no meio, o mesmo `id` volta, e basta ignorar o repetido.
- `json --dias 7` devolve o que vence logo, o que passou sem ser resolvido e o que foi resolvido hoje, com `numero`, `nome`, `data`, `repete` e `resolvido`. É o que o painel Tarefas mostra.
- `resolver` e `reabrir` aceitam `--data 2027-03-14`, a data que estava na tela. Assim, um clique perto da meia-noite não resolve a vez errada.
- `CORTANA_VENCIMENTOS` aponta para outro arquivo nos testes.
- Este script usa funções de `tarefas/tarefas.py`.

## Testar

```bash
python3 -m unittest discover vencimentos
```

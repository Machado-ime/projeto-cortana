# Vencimentos

Guarda datas que não podem passar: seguro, documentos, contas. Sem IA, só Python. Os dados ficam em `vencimentos/dados/` (informação pessoal: não publicar). Guarde só o nome e a data, nunca número de documento, apólice ou cartão.

**Situação:** o script está pronto. Falta ligá-lo à Cortana: por enquanto, ela não conhece os vencimentos e nenhum aviso aparece na tela.

## Usar no terminal

A partir da pasta do projeto:

```bash
python3 vencimentos/vencimentos.py adicionar "Seguro do carro" 14/03/2027
python3 vencimentos/vencimentos.py adicionar "Aluguel" 31/01/2027 --repete mensal
python3 vencimentos/vencimentos.py listar
python3 vencimentos/vencimentos.py proximos --dias 14
python3 vencimentos/vencimentos.py remover 1
```

- `--repete` aceita `mensal` ou `anual`. Sem ele, a data vale uma vez.
- Dia 31 em mês curto vira o último dia do mês; 29/02 vira 28/02 nos anos comuns. Para isso, informe a data original: `31/01/2027`, e não `28/02/2027`.
- Um item que se repete pode começar no passado (`29/02/2024`).
- Um vencimento único que passou continua na lista até ser removido.

## Quando avisa

- Data única: 30 e 2 dias antes. Mensal e anual: 2 dias antes.
- Com o computador desligado no dia do aviso, ele sai na volta, dizendo quantos dias faltam ou há quantos venceu.

## Para ligar ao motor

- `avisos` devolve uma lista JSON com `id` (único), `numero`, `chave`, `nome`, `data`, `faltam` e `texto`. Só lê.
- Para cada aviso, na ordem: guardar pelo `id` e só depois rodar `avisado NUMERO CHAVE`. Se cair no meio, o mesmo `id` volta, e basta ignorar o repetido.
- `CORTANA_VENCIMENTOS` aponta para outro arquivo nos testes. A função `ambiente()` do motor precisa repassar essa variável.
- Este script usa funções de `tarefas/tarefas.py`.

## Testar

```bash
python3 -m unittest discover vencimentos
```

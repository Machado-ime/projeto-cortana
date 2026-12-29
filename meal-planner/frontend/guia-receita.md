# Guia: passar uma receita para o formato da ficha

Você vai receber uma receita em qualquer formato: texto, foto, link ou explicação falada. Devolva a mesma receita no modelo de ficha abaixo, em português do Brasil, e nada além da ficha. Se a receita ainda não foi enviada, peça por ela.

## Regras

1. Só **Nome** e **Categoria** são obrigatórios. Um produto pronto, como um iogurte, pode ter só o começo da ficha.
2. Não invente nada. Se a receita não diz o tempo, o rendimento ou uma quantidade, apague essa linha da ficha ou siga a regra 5. Não complete por conta própria.
3. Não inclua calorias nem nutrientes.
4. **Categoria** é uma destas: Proteínas, Legumes, Folhas, Frutas, Prontos. Escolha pelo ingrediente principal. O que não couber nas outras fica em Prontos.
5. **Ingredientes:** um por linha, na ordem da receita, assim: `- quantidade | unidade | nome | detalhe`.
   - A quantidade é um número (`2` ou `0,5`) ou uma faixa (`2 a 3`). Fração vira número: ½ é `0,5`.
   - Sem medida certa, escreva `a gosto` na quantidade e deixe a unidade vazia.
   - A unidade é uma destas, sempre no singular: g, kg, ml, l, colher de chá, colher de sopa, xícara, un, dente, fatia, maço, folha, pitada, lata, pacote.
   - Se a receita usa outra medida, como copo ou filé, não converta: use `un` e ponha a medida no detalhe.
   - O nome é só o alimento. Picado, sem casca, em temperatura ambiente ou opcional vão no detalhe. Sem detalhe, deixe vazio.
6. **Modo de preparo:** passos numerados, uma ação principal em cada um, com o tempo e o fogo que a receita disser.
7. **Dicas:** uma por linha. Troca de ingrediente e ponto de atenção ficam aqui.
8. Apague as partes que ficarem vazias, inclusive o título delas.
9. Limites: 60 ingredientes, 40 passos e 20 dicas. Nome e detalhe com até 120 letras; rendimento e tempo com até 80.

## Modelo

```
# Nome da receita

Categoria:
Rendimento:
Tempo de preparo:
Refeição mais comum: (café da manhã, colação, almoço, lanche, jantar ou ceia)
O que é: (uma frase)
Como guardar:

## Ingredientes
- quantidade | unidade | nome | detalhe

## Modo de preparo
1. Primeiro passo.

## Dicas
- Uma dica.
```

## Exemplo preenchido

```
# Purê de abóbora

Categoria: Legumes
Rendimento: 2 a 3 porções
Tempo de preparo: 25 a 30 minutos
Refeição mais comum: almoço
O que é: Purê cremoso de abóbora com alho.

## Ingredientes
- 500 | g | Abóbora | sem casca, em cubos
- 2 | dente | Alho | picado
- 1 a 2 | colher de sopa | Manteiga |
- a gosto | | Sal |

## Modo de preparo
1. Cozinhe a abóbora em água até ficar macia e escorra.
2. Doure o alho na manteiga, em fogo baixo.
3. Junte a abóbora, amasse até ficar cremoso e acerte o sal.

## Dicas
- Escorra bem a abóbora para o purê não ficar aguado.
```

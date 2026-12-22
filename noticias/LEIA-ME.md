# Notícias e temas

Busca novidades nas fontes escolhidas e mostra só o que ainda não apareceu. Sem IA, só Python, sem instalar nada.

## Usar no terminal

A partir da pasta do projeto:

```bash
python3 noticias/noticias.py novas     # busca e mostra o que é novo
python3 noticias/noticias.py ultimas   # repete a última leva, sem internet
python3 noticias/noticias.py fontes    # mostra os temas e as fontes
```

`novas` marca como visto o que mostrou, então cada item aparece uma vez. O que passou do limite fica para a próxima vez.

## Escolher temas e fontes

Copie `temas.exemplo.json` para `dados/temas.json` e edite. A pasta `dados/` não vai para o GitHub.

- `itens_por_tema`: quantos itens mostrar por tema em cada busca.
- `dias`: ignora o que for mais antigo que isso.
- `fontes`: endereços de feeds RSS ou Atom, sempre `https`.
- `palavras`: mostra só itens com uma delas no título ou no resumo. Vazio mostra tudo. Acento e maiúscula não importam; `robot*` vale para `robotics`. Use em fontes enormes, como o arXiv.

## Segurança

O script só acessa os endereços do arquivo, não segue para outro site, recusa a rede interna e limita cada fonte a 5 MB e cerca de 20 segundos sem resposta. Uma fonte com problema aparece em `FONTES COM FALHA` e não atrapalha as outras.

## Testar

```bash
python3 -m unittest discover noticias
```

Os testes usam feeds inventados e não acessam a internet.

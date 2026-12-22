# Agenda do Cortana

Mostra os compromissos da sua Google Agenda no terminal. **Só lê**: não cria, muda nem apaga nada. Não usa IA e não gasta o plano.

## Configurar (uma vez)

1. No computador, abra a Google Agenda no navegador e entre em **Configurações** (engrenagem).
2. Na esquerda, clique no nome da sua agenda e depois em **Integrar agenda**.
3. Copie o **Endereço secreto no formato iCal**. Não use o endereço "público": o secreto tem a palavra `private` no meio, e o script só aceita ele.
4. No terminal do Ubuntu:

```bash
cd ~/projeto_cortana/agenda && python3 agenda.py configurar
```

Cole o endereço quando ele pedir. Ele não aparece na tela.

**O endereço é uma senha de leitura da sua agenda.** Quem o tiver vê tudo. Não o cole em conversas nem no chat com o Claude ou a Cortana. Ele fica em `~/.config/cortana/agenda.url`, fora do projeto. Se vazar, volte à mesma tela do Google e clique em **Redefinir**.

Se a opção não aparecer, a conta não permite. É comum em contas de empresa ou instituição.

## Usar

```bash
cd ~/projeto_cortana/agenda && python3 agenda.py semana
```

Também existem `hoje`, `amanha` e `mes` (hoje e os próximos 30 dias).

## Como funciona

1. `baixar` busca um arquivo de calendário no endereço secreto.
2. `ler_eventos` separa os compromissos.
3. `repeticoes` calcula os que se repetem, como uma aula toda segunda.
4. `montar_texto` organiza por dia.

Testes, com compromissos inventados:

```bash
cd ~/projeto_cortana && python3 -m unittest discover agenda
```

## Limites

- Uma mudança feita na agenda pode demorar a aparecer aqui.
- Convites que você recusou podem continuar aparecendo.
- A conversa da Cortana lê a agenda pelas Skills `google-calendar*` (ver `COMO_TESTAR.md`). O HUD não mostra o pedido de aprovação: aprove no Control UI.

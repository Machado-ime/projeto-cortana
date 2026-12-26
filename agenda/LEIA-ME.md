# Agenda do Cortana

`agenda.py` mostra os compromissos da sua Google Agenda no terminal e **só lê**. `agenda_google.py` cria, muda e exclui, se você ligar (veja "Criar, mudar e excluir"). Não usa IA e não gasta o plano.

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

Também existem `hoje`, `amanha` e `mes` (hoje e os próximos 30 dias). Com `--json` no fim, a mesma leitura sai em um formato para outro programa; o motor usa `mes --json` para conferir conflitos.

O que tem hora e está marcado como livre no Google sai com `(livre)` no fim da linha. Um dia inteiro que ocupa o dia sai com `(ocupado)`. O contrário é o normal e não ganha marca.

## Como funciona

1. `baixar` busca um arquivo de calendário no endereço secreto.
2. `ler_eventos` separa os compromissos.
3. `repeticoes` calcula os que se repetem, como uma aula toda segunda.
4. `juntar` tira o convite repetido em duas agendas.
5. `montar_texto` organiza por dia.

Testes, com compromissos inventados:

```bash
cd ~/projeto_cortana && python3 -m unittest discover agenda
```

## Criar, mudar e excluir

1. Com a conta da agenda, crie a [permissão pessoal](https://console.cloud.google.com/auth/overview/personal?clientType=desktop) do tipo **Desktop app** e baixe o JSON.
2. No mesmo projeto, ative a [API da Agenda](https://console.cloud.google.com/flows/enableapi?apiid=calendar-json.googleapis.com) e, se quiser os e-mails, a [API do Gmail](https://console.cloud.google.com/flows/enableapi?apiid=gmail.googleapis.com).
3. Rode `python3 agenda/agenda_google.py entrar CHAVE.json`, abra o link no navegador deste computador e autorize. Se o administrador da conta bloquear o Gmail, ligue só a agenda: `entrar CHAVE.json agenda`. Depois o JSON baixado pode ser apagado.

A Cortana percebe sozinha. Cada mudança é conferida, aparece na tela e só vai ao Google com a sua aprovação. O pedido leva a versão do compromisso que você viu: se ele mudou nesse meio-tempo, o Google recusa. A leitura também passa a ser na hora, sem o atraso do endereço secreto.

- A permissão é `calendar.events.owned`: só compromissos de agendas suas. Fica em `~/.config/cortana/agenda-google.json`, legível só por você. Com o login único, a chave do Gmail (`gmail.json`) é a mesma e também alcança a agenda.
- Para desligar, apague esse arquivo e remova o acesso em [Conta Google](https://myaccount.google.com/connections). Isso desliga também o Gmail, se o login foi um só.
- Não faz: convidar pessoas, mudar a regra de repetição, mudar "desta em diante", mexer em agendas que não são a principal. Os conflitos são os da agenda principal.
- Quando um compromisso seu tem convidados, o Google avisa todos por e-mail da mudança. A tela diz isso antes.

## Limites

- Sem a escrita ligada, uma mudança feita na agenda pode demorar a aparecer aqui.
- Convites que você recusou não aparecem. O script sabe quem é você pelo endereço da agenda; se o convite foi para outro e-mail seu, ele continua aparecendo.
- A Cortana lê a agenda pelo motor, sem pedir aprovação, e segue os guias `google-calendar*` (ver `COMO_TESTAR.md`).

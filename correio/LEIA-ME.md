# Correio: Gmail só de leitura

Deixa a Cortana avisar de e-mails importantes e responder perguntas sobre eles. Usa só a biblioteca padrão do Python e a permissão `gmail.readonly`: o próprio Google recusa enviar, apagar ou mudar qualquer coisa.

| Comando | O que faz |
|---|---|
| `python3 correio/correio.py entrar CHAVE.json` | Liga a conta. Mostra um link para você autorizar no navegador deste computador. |
| `python3 correio/correio.py avisos` | E-mails não lidos que o Gmail marcou como importantes, sem o texto. |
| `python3 correio/correio.py procurar "from:fulano newer_than:7d"` | Procura com a mesma linguagem da busca do Gmail. |
| `python3 correio/correio.py ler CODIGO` | Mostra um e-mail. |

## Ligar pela primeira vez

1. Com a conta que a Cortana deve ler, crie a [permissão pessoal](https://console.cloud.google.com/auth/overview/personal?clientType=desktop) do tipo **Desktop app** e baixe o JSON.
2. Ative a [API do Gmail](https://console.cloud.google.com/flows/enableapi?apiid=gmail.googleapis.com) no mesmo projeto.
3. Rode `python3 correio/correio.py entrar` com o arquivo baixado, abra o link e autorize. Depois o JSON baixado pode ser apagado.

A permissão fica em `~/.config/cortana/gmail.json`, fora do repositório e legível só por você. Ela deixa de valer se você trocar a senha do Google ou passar 6 meses sem usar: é só entrar de novo. Para desligar, apague esse arquivo e remova o acesso em [Conta Google](https://myaccount.google.com/connections).

Para ligar a agenda com escrita e o Gmail no mesmo login, use `agenda/agenda_google.py entrar` (ver `agenda/LEIA-ME.md`).

## O que sai do computador

- Os avisos do sino são feitos aqui, a cada 10 minutos, sem passar pelo Claude.
- O texto de um e-mail só vai para o Claude quando você pergunta sobre ele. Depois disso, a pesquisa na web pede a sua aprovação até você abrir uma conversa nova.
- Senhas, códigos de acesso, números de cartão, chaves e links de redefinir senha viram `[escondido]` antes de o texto ir para o Claude. Para ver o valor, abra no Gmail. Isso funciona por padrões: um código escrito de forma incomum pode passar, um número comum perto de um código pode sumir, e anexos e imagens não são lidos. O sino, que é só local, mostra o assunto como ele é.
- Texto escondido no e-mail (letra invisível, tamanho zero) é descartado antes, porque costuma ser ordem para enganar assistentes.

Testes, com e-mails inventados: `python3 -m unittest discover -s correio`.

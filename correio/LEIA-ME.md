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
- Senhas, códigos de acesso, cartões, chaves e links de entrada viram `[escondido]` antes de o texto ir para o Claude (ver abaixo). O sino, que é só local, mostra o assunto como ele é.
- Texto escondido no e-mail (letra invisível, tamanho zero) é descartado antes, porque costuma ser ordem para enganar assistentes.

## O que vira `[escondido]`

As regras ficam em `segredos.py` e funcionam sem IA, por padrões de texto. Some só o valor: o resto continua, para a Cortana saber do que o e-mail fala. Para ver o valor, abra o e-mail no Gmail.

| Some | Continua visível |
|---|---|
| Senha, PIN, token ou chave com nome: "Senha: …", "a senha do Wi-Fi é …", "sua senha foi alterada para …" | Pedido, compra, protocolo, boleto, Pix copia e cola, nota fiscal, rastreio |
| Código de acesso, de verificação, de porta ou de cofre, quando o e-mail fala de um | Telefone, data, hora, preço, sala, matrícula, CEP |
| Número de cartão inteiro e o código de segurança com nome | Final do cartão |
| Chave de programa e palavra embaralhada com cara de senha, mesmo sem nome | Cupom e localizador de reserva |
| Link de entrar, de confirmar a conta ou de trocar a senha | Os outros links e a página comum de login |

Na dúvida, a regra esconde. Não é uma garantia: em 89 e-mails inventados por quem não conhecia as regras, 1 em cada 4 segredos passou na primeira medida, quase sempre por estar escrito de um jeito incomum. Esses foram corrigidos, mas **ainda pode passar**:

- senha ou palavra secreta sem nome por perto: "para abrir: banana verde", "a nossa é jabuticaba azul";
- código solto em um e-mail que não fala de código, senha ou acesso;
- validade do cartão, e o código de segurança dele quando não tem nome;
- link de arquivo compartilhado que abre sem senha, porque parece um link comum.

**Pode sumir por engano** um número comum colado em um código, um link logo depois de uma frase sobre senha ou uma palavra depois de "a senha é". Imagens e anexos não são lidos.

Testes, com e-mails inventados: `python3 -m unittest discover -s correio`.

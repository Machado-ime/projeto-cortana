# Como parear a Cortana (HUD) com o seu Gateway

Parear é apresentar o navegador ao OpenClaw, uma única vez. Faça você mesmo, sem pressa.

## Antes de começar

- A **chave do Gateway** é a senha mestra do seu OpenClaw. Cole-a somente na tela da Cortana. Nunca no chat com o Claude ou com a Cortana, nem em arquivos ou capturas de tela.
- Use um navegador normal (não anônimo), de preferência sem extensões desconhecidas.

## Passos

**1. Confira o Gateway** (terminal do Ubuntu):

```bash
openclaw gateway status
```

Esperado: ele aparece em execução.

**2. Ligue a página:**

```bash
cd ~/projeto_cortana/frontend && npm start
```

Esperado: depois de alguns segundos aparece o endereço com a porta 5173. Deixe este terminal aberto.

**3. No navegador do Windows, abra** `http://localhost:5173` (com `localhost`, não `127.0.0.1`).

Esperado: a tela "Conectar este navegador".

**4. Em um segundo terminal do Ubuntu, mostre a chave:**

```bash
openclaw gateway auth-token --show
```

**5. Copie a chave, cole no campo da tela e clique em Conectar.** Depois limpe o terminal com `clear` (isso limpa a tela, mas o histórico de rolagem pode guardar a chave: feche esse segundo terminal). Se usar o histórico da área de transferência do Windows (Win+V), apague a chave de lá também.

Esperado: a tela passa a "conectando" e depois mostra a conversa.

**6. Se aparecer "Falta a sua aprovação":** copie o comando mostrado na tela (`openclaw devices approve ...`), rode no terminal e clique em **Já aprovei**. Se ela pedir a chave de novo, cole-a outra vez.

**7. Confira o que foi criado:**

```bash
openclaw devices list
```

Esperado: um dispositivo chamado Cortana, só com `operator.read` e `operator.write`.

**8. Faça um teste:** envie `Olá, responda apenas "funcionando".`

Esperado: a resposta aparece aos poucos. Isso usa o seu plano Claude Pro.

**9. Recarregue a página (F5).** Esperado: conecta sozinha, sem pedir a chave, e a conversa continua lá.

## Se algo der errado

| Aparece | O que fazer |
|---|---|
| "O Gateway não aceitou esta chave" | Copie a linha inteira, sem espaços. |
| "Conexão perdida" ou fica em "conectando" | Rode `openclaw gateway status`. |
| `Port 5173 is already in use` | A página já está ligada em outro terminal. |
| A página não abre no Windows | Confira se o terminal do passo 2 continua aberto. |
| Outra mensagem de bloqueio | Anote o texto (sem a chave) e peça ajuda. |

## Desfazer

Na tela, em **Configurações**, escolha "Esquecer este navegador". Para cancelar também no Gateway:

```bash
openclaw devices list
openclaw devices remove ID_DO_DISPOSITIVO
```

Para desligar a página: `Ctrl+C` no terminal do passo 2. O OpenClaw continua rodando.

Mais detalhes em `LEIA-ME.md`.

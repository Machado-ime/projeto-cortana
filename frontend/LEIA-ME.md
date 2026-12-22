# Cortana: a interface

Uma página própria que conversa direto com o OpenClaw. Ela não altera o OpenClaw e não usa IA sozinha: o modelo só trabalha quando você envia uma mensagem, com o seu plano Claude Pro.

## Abrir

No terminal do Ubuntu:

```bash
cd ~/projeto_cortana/frontend && npm start
```

Depois abra **http://localhost:5173** no navegador do Windows. Deixe o terminal aberto enquanto usa; `Ctrl+C` encerra a página, e o OpenClaw continua rodando.

Use sempre `localhost`, e não `127.0.0.1`. Para o navegador são dois sites diferentes, e cada um pediria o seu pareamento.

## Conectar pela primeira vez

1. No terminal, rode `openclaw gateway auth-token --show`. Ele mostra a chave do Gateway.
2. Cole a chave na tela e clique em **Conectar**.

A chave é a senha mestra do seu OpenClaw. Não a cole em conversas, e-mails ou arquivos, nem no chat com a Cortana ou com o Claude.

### O que acontece por trás

| Passo | O que é |
|---|---|
| Identidade | O navegador cria um par de chaves só dele. A parte secreta não pode ser exportada. |
| Pareamento | A chave do Gateway prova que você é o dono. Ela fica só na memória e é descartada ao conectar. |
| Credencial própria | O Gateway devolve uma credencial deste navegador, que só permite ler conversas e enviar mensagens. |
| Cofre | A credencial é guardada cifrada no navegador. Nas próximas vezes, a conexão é automática. |

**Limite desta proteção:** ela impede que alguém copie a credencial lendo os arquivos do navegador. Não protege contra um programa malicioso já rodando no seu usuário, nem contra uma extensão com acesso à página.

### Desconectar um navegador

Em **Configurações**, "Esquecer este navegador" apaga a credencial daqui. Para cancelá-la também no Gateway, liste os dispositivos e remova o que se chama Cortana:

```bash
openclaw devices list
```

```bash
openclaw devices remove ID_DO_DISPOSITIVO
```

## Como as peças se encaixam

```
Navegador (Windows)                          Ubuntu (WSL2)
tela  <->  conversa  <->  conexão  <-- WebSocket -->  Gateway  ->  agente  ->  Claude
```

| Arquivo | Responsabilidade |
|---|---|
| `src/configuracao.ts` | Endereço do Gateway e nome da conversa. Nenhum segredo. |
| `src/gateway/conexao.ts` | Conectar, parear, perceber quedas e reconectar. |
| `src/gateway/cofre.ts` | Guardar a identidade e a credencial. |
| `src/gateway/conversa.ts` | Regras da conversa: juntar os pedaços da resposta, não duplicar, saber o que está em andamento. |
| `src/usarCortana.ts` | Liga essas peças à tela. |
| `src/componentes/` | O que você vê: esfera, conversa, módulos e pareamento. |
| `src/estilo.css` | Cores e disposição. As cores ficam no topo. |

O protocolo vem das bibliotecas oficiais `@openclaw/gateway-client` e `@openclaw/gateway-protocol`, na mesma versão do Gateway instalado (2026.12.16). **Ao atualizar o OpenClaw, atualize as duas também** e rode os testes.

### Por que não há um serviço intermediário

Ele serviria para esconder a chave do navegador. Como o pareamento oficial já dá ao navegador uma credencial limitada, sem guardar a chave, o serviço só acrescentaria um programa para manter e proteger.

## O que ela ainda não faz

- Agenda, Tarefas, Projetos e Arquivos são atalhos reservados. Não mostram dados.
- **Aprovar comandos** continua no Control UI. Se a Cortana pedir uma aprovação, responda por lá.
- Comandos com `/` são bloqueados, porque mudam a conversa no OpenClaw.
- Não envia imagens nem arquivos.

## Mexer no código

`npm run dev` abre a página em modo de edição: ela se atualiza a cada arquivo salvo. `npm test` confere as regras. Os testes de `testes/gateway.test.ts` só rodam contra um Gateway separado, de teste; nunca aponte para o seu.

## Problemas comuns

| Aparece | O que fazer |
|---|---|
| "Conexão perdida. Tentando de novo" | Veja se o Gateway está ligado: `openclaw gateway status`. A tela volta sozinha. |
| "O Gateway não aceitou esta chave" | Copie a linha inteira, sem espaços. |
| "O Gateway não reconhece mais este navegador" | O dispositivo foi removido ou a chave mudou. Pareie de novo. |
| `Port 5173 is already in use` | A página já está aberta em outro terminal. |

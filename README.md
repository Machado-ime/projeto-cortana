# Projeto Cortana

Assistente pessoal local, com motor próprio sobre o [Agent SDK do Claude](https://code.claude.com/docs/en/agent-sdk/overview), feito para aprender enquanto se constrói. Comece por [motor/LEIA-ME.md](motor/LEIA-ME.md).

| Pasta | O que tem |
|---|---|
| `motor/` | O programa que conversa com o Claude, pede aprovações e serve a tela |
| `tarefas/` | Lista de tarefas e prazos em Python |
| `agenda/` | Google Agenda: leitura e, se você ligar, criar, mudar e excluir com aprovação |
| `correio/` | Leitor do Gmail (só leitura) |
| `noticias/` | Leitor de notícias por tema (RSS e Atom) |
| `vencimentos/` | Vencimentos e renovações, com avisos |
| `resumo/` | Junta agenda, tarefas, lembretes, vencimentos e clima para o resumo da manhã |
| `meal-planner/` | Nutrição: registro do que você come, receitas, despensa e compras |
| `voz/` | Instalação da transcrição de voz local |
| `frontend/` | Interface própria (React + TypeScript) |
| `skills/` | Guias que a Cortana lê conforme o assunto |
| `arquivo/` | Peças antigas, da época do OpenClaw |
| `.claude/agents/` | Subagentes usados no desenvolvimento |

O serviço em `motor/servicos/` supõe o projeto em `~/projeto_cortana`.

## Licença

[MIT](LICENSE).

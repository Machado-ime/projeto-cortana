# Lista de tarefas

Guarda tarefas e prazos em `tarefas/dados/tarefas.json` (informação pessoal: não publicar). Sem IA, só Python.

## Usar no terminal

A partir da pasta do projeto:

```bash
python3 tarefas/tarefas.py adicionar "Entregar relatório" --prazo sexta
python3 tarefas/tarefas.py listar
python3 tarefas/tarefas.py concluir 1
python3 tarefas/tarefas.py reabrir 1
```

Prazos: `hoje`, `amanhã`, dia da semana, `25/12` ou `25/12/2026`. Ainda não dá para apagar nem editar.

## Testar

```bash
python3 -m unittest discover tarefas
```

Os testes usam um arquivo temporário e não mexem nas suas tarefas.

## Cortana

A Skill está instalada em `~/.openclaw/workspace/skills/tarefas/` (cópia de `tarefas/skill-rascunho/SKILL.md`). Em uma conversa nova, use `/tarefas`. O `exec` pede aprovação no Control UI.

Para remover: apague a pasta `~/.openclaw/workspace/skills/tarefas/`.

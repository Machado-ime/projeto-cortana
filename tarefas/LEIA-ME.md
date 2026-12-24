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

### Lembretes e concluídas

```bash
python3 tarefas/tarefas.py lembrar 1 "sexta 14:30"
python3 tarefas/tarefas.py adiar 1 10
python3 tarefas/tarefas.py lembretes
python3 tarefas/tarefas.py lembretes --hoje
python3 tarefas/tarefas.py tirar-lembrete 1
python3 tarefas/tarefas.py concluidas --dias 7
```

- O lembrete é a hora de avisar, com dia e hora. O prazo continua sendo só uma data.
- `adiar` recebe minutos e conta a partir de agora ou, se o lembrete ainda não chegou, a partir dele.
- Concluir guarda o dia; reabrir apaga. As tarefas concluídas antes disso não têm data e ficam fora da conta.

Pela Cortana: "me lembra de ligar para a oficina amanhã às 9h". O aviso aparece como mensagem na conversa.

### Como o motor usa

- `vencidos` devolve uma lista JSON com `id` (único), `numero`, `descricao` e `lembrete`. Só lê.
- Para cada um: guardar o aviso pelo `id` e só depois rodar `avisado NUMERO LEMBRETE`. Se cair no meio, o mesmo `id` volta, e basta ignorar o repetido.
- Se o lembrete foi adiado nesse intervalo, `avisado` não marca nada, e o novo horário continua valendo.

## Testar

```bash
python3 -m unittest discover tarefas
```

Os testes usam um arquivo temporário e não mexem nas suas tarefas.

## Cortana

As regras de uso estão em `skills/tarefas/SKILL.md`, e o motor da Cortana (`motor/`) chama este script. No HUD, comece com `/tarefas`. Ver a lista não pede aprovação; adicionar, concluir e reabrir pedem um clique em **Aprovar**, na própria tela.

### Tarefas a partir de anotações

Cole o texto depois do comando:

```
/tarefas Ache as tarefas destas anotações: (seu texto)
```

A Cortana mostra as tarefas com letras (A, B, C) e separa decisões, dúvidas e o que é de outras pessoas. Nada é gravado nessa hora. Responda, por exemplo, `A e B` ou `todas; C para 20/01`, e só essas entram na lista. Cada gravação pede uma aprovação.

O texto colado é enviado ao modelo de IA: não cole senhas.

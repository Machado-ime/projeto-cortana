# Resumo da manhã

Junta a agenda de hoje, as tarefas abertas e o clima. O script só reúne os dados e não usa IA; a Cortana escreve o resumo com a Skill `resumo-da-manha`.

## Usar

No HUD, peça: **"Faça o resumo da manhã."** Gasta um pouco do plano, porque usa IA.

Para ver só os dados, sem IA:

```bash
cd ~/projeto_cortana && python3 resumo/resumo.py
```

Trocar a cidade:

```bash
python3 resumo/resumo.py configurar "Cidade, Estado"
```

A cidade fica em `~/.config/cortana/cidade.json`, fora do projeto. As coordenadas dela são enviadas ao Open-Meteo, um serviço gratuito de clima. A agenda e as tarefas não são.

## Automático

De segunda a sexta, às 6h15, o resumo aparece sozinho na conversa do HUD. O computador precisa estar ligado e acordado, com o WSL e o OpenClaw rodando. Cada vez gasta um pouco do plano.

```bash
openclaw automations list
openclaw automations disable 8306c285-9f41-441f-b74c-9647afb12573
openclaw automations enable 8306c285-9f41-441f-b74c-9647afb12573
```

A automação só roda entre 6h e 12h, para um resumo atrasado não aparecer à noite. Com pouca memória livre (por exemplo, com um modelo do Ollama carregado), a execução pode falhar.

## Se uma fonte falhar

Ela aparece como `(FALHOU)`, com o motivo, e as outras continuam. Assim uma falha nunca parece um dia livre.

## Testes

Com dados inventados e sem internet:

```bash
cd ~/projeto_cortana && python3 -m unittest discover resumo
```

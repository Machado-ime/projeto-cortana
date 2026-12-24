# Resumo da manhã

Junta a agenda de hoje, as tarefas abertas, os lembretes de hoje, o que vence em 7 dias e o clima. O script só reúne os dados e não usa IA; a Cortana escreve o resumo com o guia `skills/resumo-da-manha`.

## Usar

No HUD, peça: **"Faça o resumo da manhã."** Gasta um pouco do plano, porque usa IA.

Para ver só os dados, sem IA:

```bash
cd ~/projeto_cortana && python3 resumo/resumo.py
```

Só a previsão do tempo (`hoje`, `amanha` ou `semana`); no HUD, "vai chover amanhã?":

```bash
python3 resumo/resumo.py clima semana
```

Trocar a cidade:

```bash
python3 resumo/resumo.py configurar "Cidade, Estado"
```

A cidade fica em `~/.config/cortana/cidade.json`, fora do projeto. As coordenadas dela são enviadas ao Open-Meteo, um serviço gratuito de clima. O resto não é.

## Resumo da semana

Domingo, às 19h, aparece sozinho na conversa do HUD: tarefas concluídas nos últimos 7 dias, atrasadas e dos próximos 7 dias, agenda de hoje e dos próximos 7 dias e vencimentos de 14 dias. Não usa IA. Se o computador estava desligado, sai quando a Cortana ligar, até segunda ao meio-dia.

Para ver a qualquer hora:

```bash
python3 resumo/resumo.py semana
```

## Automático

De segunda a sexta, às 6h15, o resumo aparece sozinho na conversa do HUD. O computador precisa estar ligado e acordado, com o WSL aberto. Se não estava, o resumo sai quando a Cortana ligar, até o meio-dia. Sai uma vez por dia e gasta um pouco do plano.

Quem cuida do horário é o motor (`motor/resumo.ts`). Para mudar um horário, edite `MANHA` ou `SEMANA` nesse arquivo e rode `systemctl --user restart cortana`.

## Se uma fonte falhar

Ela aparece como `(FALHOU)`, com o motivo, e as outras continuam. Assim uma falha nunca parece um dia livre.

## Testes

Com dados inventados e sem internet:

```bash
cd ~/projeto_cortana && python3 -m unittest discover resumo
```

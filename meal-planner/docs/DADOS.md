# Dados e backups

## Onde ficam

| O quê | Onde |
|---|---|
| Tudo (preferências, despensa, receitas, planos, listas, histórico, preços) | `data/meal-planner.sqlite` |
| Backups | `data/backups/` |
| Chaves de acesso | `~/.config/cortana/meal-planner/` (só o dono lê) |
| Modelos de IA | `~/.ollama/` |

Existe uma cópia só dos dados. A tela e a Cortana usam a mesma API, então não há como divergirem. A Cortana não guarda nada.

**Por que SQLite:** a tela, a Cortana e a IA podem gravar ao mesmo tempo. Com um CSV solto, uma gravação interrompida perderia dados. No SQLite, cada mudança entra inteira ou não entra.

## Formatos do projeto original

Em **Preferências > Seus dados**:

- **Baixar tudo** gera um `.zip` com `meal-planner-config.json`, `pantry-fridge.csv`, `meal-history/`, `recipes/`, `meal-plans/` e `shopping-lists/`.
- **Importar** aceita `meal-planner-config.json`, `pantry-fridge.csv` e os `.txt` de `meal-history`. Antes de importar, é feito um backup. Se uma linha estiver errada, nada é gravado.

Datas nesses arquivos seguem o original (`MM-DD-AAAA`); a importação também aceita `AAAA-MM-DD`. Orçamento em dólar não é convertido: o sistema avisa e pede o valor em reais.

## Backups

- Um automático por dia em que o serviço estiver ligado; ficam os 30 últimos.
- Um antes de cada importação e de cada restauração; esses não são apagados.
- Restaurar confere se o arquivo está íntegro e guarda antes o estado atual, então dá para desfazer.

Os backups ficam no mesmo disco. Para se proteger de um defeito no computador, use **Baixar tudo** e guarde o arquivo em outro lugar.

## Quem pode o quê

| Quem | Consulta | Altera |
|---|---|---|
| Tela | Tudo | Tudo |
| Cortana (`cortana.token`) | Tudo, menos backups e exportação | Despensa, receitas, planejamento e "refeição feita", com confirmação em dois passos. Gerar propostas e listas e marcar comprado não pedem confirmação |
| Leitura (`leitura.token`) | O mesmo que a Cortana | Nada |

A API só atende em `127.0.0.1` e recusa outros endereços e outros sites. Isso protege contra a rede e contra páginas da internet, mas não contra um programa malicioso já rodando no seu computador: ele poderia abrir a tela como você.

A confirmação em dois passos impede que um pedido seja gravado na primeira chamada. Esperar o seu "sim" antes da segunda é uma instrução à Cortana, não uma trava: por isso tudo fica registrado em "Últimas mudanças".

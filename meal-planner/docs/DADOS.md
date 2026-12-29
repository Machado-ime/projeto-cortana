# Dados e backups

## Onde ficam

| O quê | Onde |
|---|---|
| Tudo o que é seu (registro, fichas, o que o agente recebeu e respondeu, alimentos, medidas, metas, preferências, despensa, compras, receitas, fotos, planos, listas, histórico, preços) | `data/meal-planner.sqlite` |
| Tabela de alimentos que vem com o programa | `backend/dados/alimentos.json` ([fontes](FONTES.md)) |
| Backups | `data/backups/` |
| Chaves de acesso | `~/.config/cortana/meal-planner/` (só o dono lê) |

Existe uma cópia só dos dados. A tela e a Cortana usam a mesma API, então não há como divergirem. A Cortana não guarda nada.

**O que sai do computador:** quando você escreve ou dita uma refeição dentro da Cortana, a frase e uma lista de até 120 alimentos vão para a Anthropic, para o Claude ler. A lista leva o nome, as medidas, como você costuma chamar cada um e se ele é seu ou você já comeu. As datas não vão.

**Pedidos e respostas do agente** ficam guardados no banco, para treinar um modelo local depois. Saem em `agente.jsonl`, no **Baixar tudo**.

**O registro guarda uma cópia dos valores.** Cada item anotado leva o nome, a quantidade e o peso daquele momento. Mudar um alimento depois não muda os dias antigos.

**Nutrientes e metas** saíram da tela e da Cortana em 29/12/2026. Os nutrientes só aparecem na setinha de um alimento. O que já estava guardado, e os valores da tabela TACO e do IBGE, continuam no banco e no **Baixar tudo**, para dar para voltar atrás.

**Por que SQLite:** a tela e a Cortana podem gravar ao mesmo tempo. Com um CSV solto, uma gravação interrompida perderia dados. No SQLite, cada mudança entra inteira ou não entra.

## Formatos do projeto original

A aba Preferências saiu da tela em 27/12/2026, e com ela os botões de baixar, importar, copiar agora e restaurar. A API continua: `GET /api/exportar`, `POST /api/importar`, `POST /api/backups` e `POST /api/backups/{nome}/restaurar`. A cópia diária não mudou.

- **Baixar tudo** gera um `.zip` com `meal-planner-config.json`, `pantry-fridge.csv`, `meal-history/`, `recipes/`, `meal-plans/` e `shopping-lists/`. Traz também `registro.csv`, `alimentos.json`, `metas.json`, `agente.jsonl`, `comidas.json` (os alimentos simples), `compras.json` e a pasta `fotos/`, que não existiam no projeto original.
- **Importar** aceita `meal-planner-config.json`, `pantry-fridge.csv` e os `.txt` de `meal-history`. Antes de importar, é feito um backup. Se uma linha estiver errada, nada é gravado.

Datas nesses arquivos seguem o original (`MM-DD-AAAA`); a importação também aceita `AAAA-MM-DD`. Orçamento em dólar não é convertido: o sistema avisa e pede o valor em reais.

## Backups

- Um automático por dia em que o serviço estiver ligado; ficam os 30 últimos.
- Um antes de cada importação, de cada restauração e de cada mudança na estrutura do banco (`antes-da-versao-8`, por exemplo); esses não são apagados.
- Um backup antigo, de antes do registro de alimentos, pode ser restaurado: ele é convertido na hora.
- Restaurar confere se o arquivo está íntegro e guarda antes o estado atual, então dá para desfazer.

Os backups ficam no mesmo disco. Para se proteger de um defeito no computador, use `GET /api/exportar` (abra http://localhost:5180/api/exportar) e guarde o arquivo em outro lugar.

## Quem pode o quê

| Quem | Consulta | Altera |
|---|---|---|
| Tela | Tudo | Tudo |
| Cortana (`cortana.token`) | Tudo, menos backups e exportação | Criar a ficha do que você comeu, sem confirmação, porque ela não conta antes de você confirmar na tela. Cadastrar alimento, despensa, receitas, receita em um dia e marcar comprado, com confirmação em dois passos. Metas, medidas, favoritos, fotos, correções do registro e confirmar ou mudar fichas, não |
| Leitura (`leitura.token`) | O mesmo que a Cortana | Nada |

A API só atende em `127.0.0.1` e recusa outros endereços e outros sites. Isso protege contra a rede e contra páginas da internet, mas não contra um programa malicioso já rodando no seu computador: ele poderia abrir a tela como você.

A confirmação em dois passos impede que um pedido seja gravado na primeira chamada. No HUD, a segunda só acontece quando você clica em **Aprovar**: quem segura é o motor da Cortana. Tudo fica registrado em "Últimas mudanças".

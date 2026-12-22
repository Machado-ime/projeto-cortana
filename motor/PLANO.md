# Separar a Cortana do OpenClaw: plano e andamento

Pedido pelo usuário em 22/12/2026. O motor passa a ser o Agent SDK do Claude, com o login do plano Pro, e o HUD continua em http://localhost:5173.

| Etapa | O que muda de lugar | Como conferir | Situação |
|---|---|---|---|
| 0. Remoção | OpenClaw desligado e desinstalado; cópia em `~/backups-cortana/openclaw-final-20261222` | Cópia restaurada e lida; Meal Planner, Ollama, OpenJarvis e Claude no ar | feita |
| 1. Motor | Agenda, tarefas, notícias, memória com aprovação | Testes sem IA; pedidos reais com dados inventados | feita |
| 2. HUD | Conversa, aprovações e voz pelo motor; serviço `cortana` | Página real no navegador de teste | feita; a 5173 fica livre quando o `npm start` antigo for fechado |
| 3. Resumo das 6h15 | Agendador do motor, seg. a sex., das 6h15 às 12h, uma vez por dia | Relógio simulado; um pedido real | feita; primeiro resumo real em 23/12/2026 |
| 4. Meal Planner e pesquisa | MCP com confirmação na tela; pesquisa isolada dos dados pessoais | Leitura real; confirmação simulada; uma pesquisa real | feita; confirmação do Meal Planner testada com Negar |
| 5. Histórico e documentos | Conversa antiga no HUD; Skills, guias e registro | Leitura na tela | feita |

Depois: a fala e a palavra "Cortana" são da frente de voz.

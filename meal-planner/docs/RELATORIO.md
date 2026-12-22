# Relatório de testes, fidelidade e limitações

Feito em 22/12/2026, só com dados inventados. O serviço definitivo foi entregue vazio.

## Fidelidade ao projeto original

| Regra original | Situação | Como ficou |
|---|---|---|
| Configuração com preferências, restrições, orçamento, tipos e início da semana | Preservada | Acrescentadas culinária, tempo máximo, porções e preparo em lote |
| Sempre verificar restrições | Preservada | Sem a confirmação das restrições, nada é gerado |
| Orçamento padrão de US$ 50 | Adaptada | Em reais e sem valor presumido |
| Despensa com item, quantidade, validade e inclusão | Preservada | Exporta e importa o `pantry-fridge.csv` |
| Priorizar o que vence antes e o mais antigo | Preservada | Vale para a lista, as sugestões e a baixa ao cozinhar |
| Atualizar a despensa ao cozinhar e comprar | Preservada | "Já fiz" e "Guardar comprados" |
| Não repetir em 14 dias | Preservada | Compara também nomes parecidos e refeições já planejadas |
| Menos prioridade para 3 usos ou mais no mês | Preservada | Vão para o fim |
| Apagar histórico com mais de 90 dias | Adaptada | Nada é apagado, como você pediu |
| De 8 a 12 opções por tipo, com nome, tempo, porções, custo e ingredientes | Preservada | O padrão é 10 |
| Uma ou duas refeições flexíveis | Preservada | O sistema pede à IA e confere pela despensa |
| Escolher e gerar receitas completas | Preservada | |
| Registrar os escolhidos no histórico da semana | Preservada | Só depois de confirmar |
| Reaproveitar ingredientes | Preservada | Pesa na escolha automática da semana |
| Preparo em lote | Adaptada | O código aponta ingredientes comuns a duas refeições ou mais |
| Lista consolidada, por seção e sem o que já há em casa | Preservada | Seções de mercado brasileiras |
| Itens básicos sempre na lista | Preservada | Editável; o que conflita com uma restrição sai, com aviso |
| Custo por refeição e total | Adaptada | Só com preços que você cadastrar, e diz quantos itens têm preço |
| Kroger, busca de preços e carrinho | Não implementada | Fora do escopo |

## Testes

| Grupo | Resultado |
|---|---|
| Regras, dados e API | 74 testes automáticos passando: soma sem duplicar, sem quantidade negativa, sem misturar unidades, sem descontar o que não existe, restrições, 14 dias, compras, custos, reinício, backup e restauração, formatos originais, permissões |
| Tela | 15 passos de uso conferidos em um navegador automático, em computador e celular |
| Independência | API, tela e IA rodaram em uma rede isolada, sem alcançar o OpenClaw nem a internet: cadastrar, consultar, gerar, salvar. O OpenClaw em si não foi desligado, para não derrubar a sua Cortana |
| IA local | Sem internet: 8 opções em 3 min 11 s e uma receita em 53 s. Pedido ambíguo recebe uma pergunta. Com a IA desligada, o resto funciona e as opções vêm das receitas salvas |
| Sem serviço pago | O código recusa endereço que não seja deste computador e modelos de nuvem; o Ollama roda com a nuvem desligada |
| Cortana por conversa | Consultou a despensa, ajustou porções, incluiu item, gerou lista, gerou 3 jantares e salvou o planejamento, gravando só depois do "sim". Recusou tirar uma restrição |
| HUD | O botão abre a aplicação, as abas carregam, e fechar e abrir de novo funciona |

**Não testado:** `openclaw mcp doctor --probe`, porque exige parar o Gateway. A verificação simples passou, e as conversas acima provam a conexão.

## Modelo escolhido

| Modelo | Tamanho | Resultado |
|---|---|---|
| `gemma4:e2b` (padrão) | 4,3 GB | Português e pratos melhores; 8 opções em 3 a 4 minutos |
| `qwen3.5:4b` | 3,2 GB | Mesma velocidade; nomes e combinações mais fracos |

Dá para trocar em Preferências. Para liberar espaço: `~/.local/ollama/bin/ollama rm qwen3.5:4b`.

## Limitações

- **Demora.** O laptop não tem placa de vídeo. Um pedido de 3 jantares levou 10 minutos com o computador ocupado.
- **Memória.** O modelo usa cerca de 4 GB dos 7,6 GB do WSL e sai 1 minuto depois do uso. Junto com o reconhecimento de voz, o WSL encheu a memória e ficou lento. Outra conversa do projeto relatou que a Cortana deixou de responder por falta de memória com o modelo carregado; isso pode acontecer enquanto um cardápio é gerado.
- **Restrições.** A conferência é por lista de palavras. Ela barra o que conhece, mas não lê rótulos nem sabe de contaminação cruzada. Em caso de alergia, confira sempre. Diabetes, pouco sódio e afins não são verificáveis, e o sistema avisa.
- **Receitas da IA** podem ter tempo ou ponto de cozimento errado, principalmente de carnes.
- **Unidades.** "3 tomates" e "300 g de tomate" não se convertem: a lista avisa em vez de descontar.
- **Uma lista por semana.** Se duas semanas usam o mesmo item da despensa, cada lista desconta o total.
- **Confirmação da Cortana.** O sistema exige dois passos, mas esperar o seu "sim" é uma instrução a ela. Tudo aparece em "Últimas mudanças".

## Para depois

- Peso médio por unidade (um tomate, 120 g), para descontar melhor.
- Preços de supermercados brasileiros.
- Meal Planner dentro do HUD, sem abrir outra aba. Hoje a página proíbe ser incorporada, por segurança.

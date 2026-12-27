# Relatório de testes, fidelidade e limitações

Feito em 22/12/2026, só com dados inventados.

## Registro de alimentos (fase 1 da Nutrição)

| Grupo | Resultado |
|---|---|
| Testes automáticos | 241 passando no total (em 27/12/2026), 16 deles das fichas e do agente. Cobrem: tabela, busca, leitura de frases, registro, totais com valor faltando, alimentos do rótulo, medidas, receitas montadas, fotos, metas, permissões, exportação, conversão do banco antigo e as ferramentas da Cortana |
| Leitura de frases | 137 frases escritas de jeitos diferentes. O que o programa não entende vira pergunta. Cada uma leva menos de 150 ms |
| Tabela | 597 linhas da TACO comparadas com o PDF: iguais |
| Tela | Conferida em um navegador automático, em tamanho de computador e de celular: registrar por frase, resolver dúvidas, cadastrar pelo rótulo, corrigir, desfazer, metas, receita com nutrientes. As nove abas abrem sem erro |
| Fichas e agente | Em 27/12/2026, com dados inventados. O Claude de verdade leu 11 frases, entre elas uma correção no meio ("dois ovos, não, três"), duas refeições juntas e uma ordem escondida no texto: escolhas sensatas, em 2 a 8 segundos cada. Em um navegador automático, em tamanho de computador e de celular, dentro da Cortana: ditar, ficha vermelha, cadastrar, recarregar, laranja, mudar a quantidade, aprovar, reabrir, excluir e desfazer. O banco da versão anterior foi convertido, e voltou, sem perder o registro. **Não testado:** ditar com a voz de verdade (o microfone e a transcrição foram simulados), um telefone real e "comi…" dito na conversa com a Cortana |
| "O mesmo de ontem" e a virada às 4h | Em 26/12/2026, em um navegador automático e com dados inventados, em tamanho de computador e de celular, na página separada e pelo endereço dela na Cortana: copiar uma refeição, trocar a refeição pela lista, tirar um item, gravar e desfazer. A virada foi conferida com o relógio do programa em 1h |
| Área Alimentos | Em 26/12/2026, em um navegador automático e com dados inventados, em tamanho de computador e de celular, na página separada e dentro da Cortana, e com o relógio à 1h: cadastrar um pronto com foto, montar uma receita, conferir a soma, filtrar, adicionar ao dia pelo +, desfazer, editar e tirar a foto. Receita antiga, com ingredientes escritos, continua inteira depois de editada. Um banco feito pela versão anterior foi convertido sem perder nada. **Não testado em um telefone real**, nem com foto tirada na hora |
| Dentro da Cortana | Em 26/12/2026, as nove abas foram usadas do começo ao fim no centro da tela dela, em tamanho de computador e de celular: 135 conferências em um navegador automático, com dados inventados. Também com a Nutrição desligada e por um telefone de mentira, com e sem autorização. **Não testado em um telefone real** |
| Cortana | As quatro ferramentas novas foram chamadas pela ponte, contra um servidor de teste. Pelo HUD, "comi 2 ovos e 1 pão francês" abriu o cartão com os itens certos, recusar não gravou nada, e a pergunta sobre o total do dia foi respondida certo. **Não testado pelo HUD:** aprovar um registro, cadastrar alimento e responder a uma dúvida da frase |

De passagem, corrigi um erro antigo da tela: abrir e salvar um item de "1.500 g" na despensa gravava 1,5 g.

**Limitações do registro**

- O agente pode errar o alimento ou a quantidade: por isso cada ficha espera a sua aprovação. Fora da Cortana, em Tarefas ou se ele falhar, a frase é lida por regras, que entendem menos jeitos de falar.
- O agente usa o mesmo plano do Claude que a Cortana, e precisa de internet.
- Medidas caseiras são médias. O resultado é uma estimativa, não uma pesagem ([o que é aproximado](FONTES.md)).
- Produto de marca precisa ser cadastrado uma vez, pelo rótulo. Não há consulta à internet nem código de barras.
- No celular, a tela abre só por dentro da Cortana, em um aparelho autorizado.
- O dia do registro vira às 4h. Antes disso, "hoje" ainda é o dia anterior e "ontem" é o dia antes dele. O planejamento, a despensa e o histórico seguem o calendário.
- A lista de compras usa o nome e o peso do alimento escolhido na receita montada: "Ovo cozido 135 g", e não "3 ovos".
- "O mesmo de" entende hoje, ontem e anteontem, não os dias da semana.

## Planejamento, receitas e mercado

### Fidelidade ao projeto original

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

### Testes da primeira versão

| Grupo | Resultado |
|---|---|
| Regras, dados e API | 74 testes automáticos passando: soma sem duplicar, sem quantidade negativa, sem misturar unidades, sem descontar o que não existe, restrições, 14 dias, compras, custos, reinício, backup e restauração, formatos originais, permissões |
| Tela | 15 passos de uso conferidos em um navegador automático, em computador e celular |
| Independência | API, tela e IA rodaram em uma rede isolada, sem alcançar o OpenClaw nem a internet: cadastrar, consultar, gerar, salvar. O OpenClaw em si não foi desligado, para não derrubar a sua Cortana |
| IA local | Sem internet: 8 opções em 3 min 11 s e uma receita em 53 s. Pedido ambíguo recebe uma pergunta. Com a IA desligada, o resto funciona e as opções vêm das receitas salvas |
| Sem serviço pago | O código recusa endereço que não seja deste computador e modelos de nuvem; o Ollama roda com a nuvem desligada |
| Cortana por conversa | Consultou a despensa, ajustou porções, incluiu item, gerou lista, gerou 3 jantares e salvou o planejamento, gravando só depois do "sim". Recusou tirar uma restrição |
| HUD | O botão abre a aplicação, as abas carregam, e fechar e abrir de novo funciona |

Esses testes foram feitos quando a Cortana ainda rodava no OpenClaw. Hoje ela usa um motor próprio (`motor/`), que chama a mesma ponte.

### Modelo escolhido

| Modelo | Tamanho | Resultado |
|---|---|---|
| `gemma4:e2b` (padrão) | 4,3 GB | Português e pratos melhores; 8 opções em 3 a 4 minutos |
| `qwen3.5:4b` | 3,2 GB | Mesma velocidade; nomes e combinações mais fracos |

A escolha era feita em Preferências, aba retirada em 27/12/2026. Para liberar espaço: `~/.local/ollama/bin/ollama rm qwen3.5:4b`.

### Limitações

- **Demora.** O laptop não tem placa de vídeo. Um pedido de 3 jantares levou 10 minutos com o computador ocupado.
- **Memória.** O modelo usa cerca de 4 GB dos 10 GB do WSL e sai 1 minuto depois do uso. Junto com o reconhecimento de voz, o WSL encheu a memória e ficou lento. Outra conversa do projeto relatou que a Cortana deixou de responder por falta de memória com o modelo carregado; isso pode acontecer enquanto um cardápio é gerado.
- **Restrições.** A conferência é por lista de palavras. Ela barra o que conhece, mas não lê rótulos nem sabe de contaminação cruzada. Em caso de alergia, confira sempre. Diabetes, pouco sódio e afins não são verificáveis, e o sistema avisa.
- **Receitas da IA** podem ter tempo ou ponto de cozimento errado, principalmente de carnes.
- **Unidades.** Na lista de mercado e na despensa, "3 tomates" e "300 g de tomate" não se convertem: a lista avisa em vez de descontar.
- **Uma lista por semana.** Se duas semanas usam o mesmo item da despensa, cada lista desconta o total.
- **Confirmação da Cortana.** O sistema exige dois passos, e o segundo espera o seu clique em **Aprovar** no HUD. Tudo aparece em "Últimas mudanças".

## Para depois

- Usar o peso por unidade, que o registro já conhece (um tomate, 100 g), também na lista de mercado e na despensa.
- Preços de supermercados brasileiros.

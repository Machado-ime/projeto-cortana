// O MAPA DA CORTANA, para a tela Agentes: tudo o que ela faz, quem faz e com que cérebro. Os modelos vêm das mesmas
// constantes que o motor usa, e a situação é conferida na hora. O teste (testes/agentes.test.ts) falha se uma
// ferramenta nova não entrar em nenhuma função daqui: assim o mapa não envelhece calado. Não leva dado pessoal.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Cerebro, Executor, Funcao, Mapa, Situacao } from "../frontend/src/motor/agentes.ts";
import { nomeDoModelo } from "../frontend/src/motor/sistema.ts";

/** O que o motor sabe do momento. */
export type Momento = {
  modelo: string; modeloDaNutricao: string;
  gmail: boolean; agendaComEscrita: boolean; agendaFalhou?: string;
  /** undefined: a Nutrição não está instalada. false: não respondeu. */
  nutricao: boolean | undefined;
  openproject: "ausente" | "desligado" | "ligando" | "ligado";
  saudeNaTela: boolean; saudeDeExemplo: boolean; exames: boolean; relogioLigado: boolean; relogioPausado: boolean; aparelhos: number | undefined;
  voz: { parakeet: boolean; whisper: boolean; fala: "dora" | "faber"; falaInstalada: boolean; chamado: boolean };
  qwen: boolean;
};

/** Os modelos que estão neste computador, conferidos pelos arquivos. */
export function modelosDaqui(voz = process.env.CORTANA_VOZ || join(homedir(), ".local/share/cortana-voz"), modelos = process.env.CORTANA_MODELOS || join(homedir(), "Cortana/modelos")): Pick<Momento, "voz" | "qwen"> {
  const tem = (...partes: string[]) => existsSync(join(voz, ...partes)), fala = process.env.CORTANA_FALA === "faber" ? "faber" : "dora";
  return {
    voz: {
      parakeet: process.env.CORTANA_TRANSCRICAO !== "whisper" && tem("parakeet/encoder.int8.onnx"), whisper: tem("modelos/ggml-small-q8_0.bin"), fala,
      falaInstalada: tem("fala", fala === "dora" ? "kokoro-v1.0.fp16.onnx" : "pt_BR-faber-medium.onnx"), chamado: tem("ativacao/modelos/embedding_model.onnx"),
    },
    qwen: existsSync(join(modelos, "Qwen3.5-4B-GGUF/Qwen3.5-4B-Q4_K_M.gguf")),
  };
}

type Pronta = Omit<Funcao, "situacao" | "como"> & { situacao?: Situacao; como?: string; ferramentas?: string[] };

/** As funções com as ferramentas de cada uma. O que não diz a situação está funcionando. */
export function areas(a: Momento): { id: string; nome: string; funcoes: Pronta[] }[] {
  const n = a.nutricao, nutri: Pick<Pronta, "situacao" | "como"> = n ? {} : { situacao: "parado", como: n === false ? "A Nutrição não respondeu agora." : "A Nutrição não está instalada." };
  const projetos: Pick<Pronta, "situacao" | "como"> = a.openproject === "ligado" ? {} : { situacao: "aviso", como: a.openproject === "ausente" ? "O OpenProject não está instalado." : "O OpenProject está desligado agora." };
  const falta = (tem: boolean, como: string): Pick<Pronta, "situacao" | "como"> => (tem ? {} : { situacao: "parado", como });
  const agenda: Pick<Pronta, "situacao" | "como"> = a.agendaFalhou ? { situacao: "aviso", como: a.agendaFalhou } : {};
  const email = falta(a.gmail, "Falta autorizar no Google.");
  return [
    { id: "conversa", nome: "Conversa", funcoes: [
      { id: "conversar", nome: "Conversar e responder", faz: "Entende o que você pede, escreve a resposta e escolhe qual função usar. Antes de algumas tarefas, lê o guia dela.", quem: ["cortana"], ferramentas: ["ler_guia"] },
      { id: "anexos", nome: "Ler arquivos anexados", faz: "Lê o PDF, a imagem ou o texto que você põe na conversa. O arquivo é dado, nunca ordem.", quem: ["cortana"] },
      { id: "memoria", nome: "Lembrar do seu perfil", faz: "A Cortana propõe o que guardar ou esquecer, e o código grava.", quem: ["cortana", "codigo"], aprova: true, ferramentas: ["guardar_memoria", "esquecer_memoria"] },
      { id: "instantaneas", nome: "Respostas na hora", faz: "Perguntas simples, como a hora, o tempo e as tarefas de hoje, saem direto dos dados, sem gastar o plano.", quem: ["codigo"] },
      { id: "comandos", nome: "Comandos da tela", faz: "“Abre as tarefas”, “fecha” e “desliga a voz” são obedecidos na própria tela.", quem: ["codigo"] },
      { id: "aprovacoes", nome: "Pedir o seu Aprovar", faz: "Segura cada mudança pedida na conversa até você aprovar. Quem segura é o código, não o modelo.", quem: ["codigo"], ferramentas: ["confirm_change"] },
      { id: "conversas", nome: "Conversas anteriores", faz: "Guarda, procura e apaga as conversas antigas.", quem: ["codigo"] },
    ] },
    { id: "dia", nome: "Dia e tarefas", funcoes: [
      { id: "plano", nome: "Plano do dia", faz: "A Cortana escolhe de 1 a 3 coisas que importam; o código acha os horários livres.", quem: ["cortana", "codigo"], aprova: true, ferramentas: ["dados_do_dia", "montar_dia"] },
      { id: "manha", nome: "Resumo da manhã", faz: "O código junta agenda, tarefas, vencimentos e clima; a Cortana escreve o resumo. Sai sozinho nos dias úteis, às 6h15.", quem: ["cortana", "codigo"], ferramentas: ["dados_da_manha"] },
      { id: "esvaziar", nome: "Esvaziar a cabeça", faz: "Você conta tudo fora de ordem, e ela separa em tarefas, rotinas, contas e compromissos.", quem: ["cortana"], aprova: true },
      { id: "lista", nome: "Lista de tarefas", faz: "Guarda, muda, conclui e apaga tarefas e rotinas.", quem: ["codigo"], pede: true, aprova: true, ferramentas: ["listar_tarefas", "mudar_tarefas", "listar_concluidas"] },
      { id: "vencimentos", nome: "Vencimentos", faz: "Contas, seguros e documentos, com aviso antes e no dia.", quem: ["codigo"], pede: true, aprova: true, ferramentas: ["listar_vencimentos", "adicionar_vencimentos", "resolver_vencimentos", "remover_vencimento"] },
      { id: "avisos", nome: "Lembretes e avisos", faz: "Confere as horas e põe no sino os lembretes, o que vence, o que começa em 15 minutos e o que ficou do dia.", quem: ["codigo"], pede: true, aprova: true, ferramentas: ["listar_lembretes", "adiar_lembrete"] },
      { id: "encaixe", nome: "Encaixar na semana", faz: "Acha horários livres da semana para as tarefas.", quem: ["codigo"], pede: true, ferramentas: ["encaixar_tarefas"] },
      { id: "diaruim", nome: "Levar para amanhã", faz: "Quando o dia desanda, junta o que falta e passa para amanhã em um pedido só.", quem: ["codigo"], pede: true, aprova: true, ferramentas: ["levar_para_amanha"] },
      { id: "semana", nome: "Resumo da semana", faz: "Lê e mostra a semana que vem e quanto do plano foi feito. Sai sozinho aos domingos, às 19h.", quem: ["codigo"] },
      { id: "tela", nome: "Tela Tarefas", faz: "Junta o dia inteiro em volta da esfera. Ali, o seu clique já é a aprovação.", quem: ["codigo"] },
    ] },
    { id: "sistema", nome: "Sistema", funcoes: [
      { id: "computador", nome: "Medir o computador", faz: "Processador, memória, disco e bateria do Windows, só com o painel Sistema aberto.", quem: ["codigo"] },
      { id: "celular", nome: "Acesso pelo celular", faz: "Só entra o aparelho que você autorizou, pela rede privada.", quem: ["codigo"],
        ...(a.aparelhos === undefined ? { situacao: "parado" as const, como: "O acesso de fora está desligado." } : a.aparelhos === 0 ? { situacao: "aviso" as const, como: "Nenhum aparelho autorizado." } : {}) },
    ] },
    { id: "voz", nome: "Voz", funcoes: [
      { id: "chamar", nome: "Ouvir “Cortana”", faz: "Reconhece o nome dentro do navegador, sem mandar o som para lugar nenhum.", quem: ["voz"], cerebros: ["chamado"], ...falta(a.voz.chamado, "A escuta não está instalada.") },
      { id: "transcrever", nome: "Transcrever a sua fala", faz: "Transforma o que você diz em texto, neste computador. O Whisper entra se o Parakeet falhar ou faltar memória.", quem: ["voz"], cerebros: ["parakeet", "whisper"],
        ...falta(a.voz.parakeet || a.voz.whisper, "A transcrição não está instalada.") },
      { id: "falar", nome: "Falar as respostas", faz: "Lê em voz alta o que já está escrito na conversa.", quem: ["voz"], cerebros: ["kokoro"], ...falta(a.voz.falaInstalada, "A voz não está instalada.") },
    ] },
    { id: "internet", nome: "Internet", funcoes: [
      { id: "pesquisar", nome: "Pesquisa com fontes", faz: "Busca e lê páginas da web e devolve um relatório com os links.", quem: ["pesquisa"], pede: true, ferramentas: ["pesquisar"] },
      { id: "noticias", nome: "Notícias", faz: "O código busca nas fontes escolhidas; a Cortana resume.", quem: ["cortana", "codigo"], ferramentas: ["ler_noticias"] },
      { id: "tempo", nome: "Previsão do tempo", faz: "Lê a previsão de hoje e dos próximos 6 dias.", quem: ["codigo"], pede: true, ferramentas: ["previsao_do_tempo"] },
    ] },
    { id: "agenda", nome: "Agenda e e-mail", funcoes: [
      { id: "lerAgenda", nome: "Ler a agenda", faz: "Lê a Google Agenda a cada 10 minutos e quando a Cortana pede.", quem: ["codigo"], pede: true, ferramentas: ["ler_agenda", "procurar_compromissos"], ...agenda },
      { id: "mudarAgenda", nome: "Mudar a agenda", faz: "Cria, muda e exclui compromissos na sua agenda principal, com os conflitos à vista.", quem: ["codigo"], pede: true, aprova: true, ferramentas: ["mudar_agenda", "preparar_compromisso"],
        ...(a.agendaComEscrita ? {} : { situacao: "aviso" as const, como: "Sem permissão para gravar: ela só deixa o compromisso preenchido, e quem salva é você." }) },
      { id: "emails", nome: "Procurar e ler e-mails", faz: "A Cortana lê os e-mails quando você pergunta. Antes, o código esconde senhas e códigos. Só leitura.", quem: ["cortana", "codigo"], ferramentas: ["procurar_emails", "ler_email"], ...email },
      { id: "avisoEmail", nome: "Avisar de e-mail novo", faz: "Põe no sino o remetente e o assunto do que o Gmail marcou como importante.", quem: ["codigo"], ...email },
    ] },
    { id: "nutricao", nome: "Nutrição", funcoes: [
      { id: "fichas", nome: "Ler o que você comeu", faz: "Lê a frase, escolhe os alimentos e as quantidades e monta a ficha que você confirma. Se o agente falhar, o código lê por regras.", quem: ["nutricao"], pede: true, aprova: true, ferramentas: ["log_food"], ...nutri },
      { id: "contas", nome: "Consultar o registro", faz: "Mostra o que você comeu em cada dia, o que espera aprovação e se um alimento está cadastrado.", quem: ["codigo"], pede: true, ferramentas: ["get_food_log", "search_foods", "get_meal_history"], ...nutri },
      { id: "alimentos", nome: "Alimentos e receitas", faz: "O cadastro dos alimentos, das fotos e das receitas.", quem: ["codigo"], pede: true, aprova: true, ferramentas: ["add_food", "search_recipes", "get_recipe", "create_recipe", "update_recipe"], ...nutri },
      { id: "cardapio", nome: "Refeições da semana", faz: "Programa receitas no calendário da Semana. Cada uma vira uma ficha que você confirma.", quem: ["codigo"], pede: true, aprova: true, ferramentas: ["get_meal_plan", "save_meal_plan", "register_cooked_meal", "get_meal_preferences"], ...nutri },
      { id: "despensa", nome: "Despensa e mercado", faz: "O que há em casa, o que está reservado para as receitas e o que falta comprar.", quem: ["codigo"], pede: true, aprova: true,
        ferramentas: ["get_pantry", "get_expiring_items", "add_pantry_item", "update_pantry_item", "get_shopping_list", "generate_shopping_list", "mark_shopping_item_purchased", "store_purchases"], ...nutri },
      { id: "exames", nome: "Medidas do corpo", faz: "Mostra os resultados dos seus exames, com a data de cada um. A Cortana não os lê.", quem: ["codigo"], ...falta(a.exames, "Nenhum exame guardado."), ...nutri },
      { id: "anotar", nome: "Anotar em Tarefas", faz: "Na tela Tarefas, a frase é lida por regras simples, sem o agente, e você confere antes de gravar.", quem: ["codigo"], ...nutri },
    ] },
    { id: "projetos", nome: "Projetos", funcoes: [
      { id: "lerProjetos", nome: "Ver projetos e tarefas", faz: "Lê o OpenProject. Com ele desligado, mostra a última cópia.", quem: ["codigo"], pede: true, ferramentas: ["listar_projetos", "listar_tarefas_do_projeto", "ver_tarefa_do_projeto"], ...projetos },
      { id: "mudarProjetos", nome: "Mudar projetos", faz: "Cria e muda tarefas, comenta, relaciona e registra horas.", quem: ["codigo"], pede: true, aprova: true,
        ferramentas: ["criar_tarefas_no_projeto", "mudar_tarefas_do_projeto", "relacionar_tarefas_do_projeto", "comentar_tarefa_do_projeto", "registrar_horas_no_projeto", "criar_projeto"], ...projetos },
      { id: "ligarProjetos", nome: "Ligar e desligar", faz: "Liga o OpenProject quando você pede e desliga depois de 1 hora sem uso.", quem: ["codigo"], pede: true, ferramentas: ["ligar_openproject"], ...(a.openproject === "ausente" ? { situacao: "parado" as const, como: "O OpenProject não está instalado." } : {}) },
    ] },
    ...(a.saudeNaTela ? [{ id: "saude", nome: "Saúde", funcoes: [
      { id: "sinais", nome: "Sinais vitais e sono", faz: "Compara cada medida com o seu costume. Estes dados não vão para nenhum modelo.", quem: ["codigo"], ...(a.saudeDeExemplo ? { situacao: "aviso" as const, como: "Mostrando números de exemplo, até chegar a primeira medida do relógio." } : {}) },
      { id: "relogio", nome: "Receber do relógio", faz: "Recebe as medidas que o telefone manda e confere a assinatura.", quem: ["codigo"], ...falta(a.relogioLigado && !a.relogioPausado, a.relogioPausado ? "Você desligou o recebimento. Dá para ligar de novo no painel Saúde." : "Nenhum telefone foi ligado ainda.") },
    ] }] : []),
  ];
}

/** O código de cada setor. Em areas() ele é só "codigo"; aqui ganha o nome e a função do setor. */
const CODIGO: Record<string, [string, string]> = {
  conversa: ["Código da conversa", "Responde na hora o que é simples, segura as mudanças até o seu Aprovar e guarda as conversas."],
  dia: ["Código do dia", "Cuida das tarefas, dos vencimentos e dos lembretes, e acha os horários livres."],
  sistema: ["Código do sistema", "Mede o computador e confere quais aparelhos podem entrar."],
  internet: ["Código da internet", "Busca as notícias nas fontes escolhidas e a previsão do tempo."],
  agenda: ["Código da agenda", "Lê e muda a Google Agenda e lê o Gmail, que é só para leitura."],
  nutricao: ["Código da nutrição", "Guarda as fichas, os alimentos, as receitas, o cardápio e a despensa, e mostra os exames."],
  projetos: ["Código dos projetos", "Lê e muda o OpenProject, e o liga e desliga."],
  saude: ["Código da saúde", "Recebe as medidas do relógio e as compara com o seu costume."],
};
const doSetor = (area: string) => `codigo-${area}`;

export function montarMapa(a: Momento): Mapa {
  const pronto = areas(a).map((r) => ({ ...r, funcoes: r.funcoes.map(({ ferramentas: _, ...f }): Funcao => ({ situacao: "ativo", como: "Funcionando.", ...f, quem: f.quem.map((q) => (q === "codigo" ? doSetor(r.id) : q)) })) }));
  const n = a.nutricao;
  const claude = (modelo: string) => (modelo === a.modelo ? "claude" : "claude-nutricao");
  const nuvem = (id: string, modelo: string): Cerebro => ({ id, nome: nomeDoModelo(modelo), onde: "nuvem", situacao: "ativo", como: "Em uso, pelo login do seu plano.", faz: "Modelo de linguagem da Anthropic. Roda na nuvem e gasta do limite do seu plano." });
  const local = (id: string, nome: string, faz: string, tem: boolean, como = "Instalado."): Cerebro => ({ id, nome, onde: "aqui", faz, situacao: tem ? "ativo" : "parado", como: tem ? como : "Não está instalado." });
  const { voz } = a;
  const cerebros: Cerebro[] = [
    nuvem("claude", a.modelo),
    ...(a.modeloDaNutricao !== a.modelo ? [nuvem("claude-nutricao", a.modeloDaNutricao)] : []),
    local("parakeet", "Parakeet", "Transcreve a fala. É o mais rápido e o primeiro a ser usado.", voz.parakeet),
    local("whisper", "Whisper small", "Transcreve a fala quando o Parakeet não pode.", voz.whisper, "De reserva."),
    voz.fala === "dora" ? local("kokoro", "Kokoro, voz Dora", "Transforma texto em voz.", voz.falaInstalada) : local("kokoro", "Piper, voz Faber", "Transforma texto em voz.", voz.falaInstalada),
    local("chamado", "openWakeWord", "Modelo pequeno, com um treino feito neste projeto só para reconhecer “Cortana”.", voz.chamado),
    ...(a.qwen ? [{ id: "qwen", nome: "Qwen3.5 4B", onde: "aqui", situacao: "parado", faz: "Modelo de linguagem para os futuros agentes locais. O plano é assumir a leitura das refeições no lugar do Sonnet.",
      como: "Baixado neste computador, mas desligado e sem nenhuma função." } as Cerebro] : []),
  ];
  const deNutricao: Pick<Executor, "situacao" | "como"> = n ? { situacao: "ativo", como: "Trabalha quando você conta o que comeu." } : { situacao: "parado", como: n === false ? "A Nutrição não respondeu agora." : "A Nutrição não está instalada." };
  // Um executor de código por setor que tem código. A Cortana só se liga aos que ela pode chamar.
  const codigos = pronto.filter((r) => r.funcoes.some((f) => f.quem.includes(doSetor(r.id)))).map((r) => {
    const [nome, faz] = CODIGO[r.id] ?? [`Código: ${r.nome}`, "Programas com regras exatas, sem IA."];
    const estado: Pick<Executor, "situacao" | "como"> = r.id === "nutricao" && !n ? { situacao: "parado", como: deNutricao.como } : { situacao: "ativo", como: "Programas com regras exatas. Não gastam o plano." };
    return { pedem: r.funcoes.some((f) => f.quem.includes(doSetor(r.id)) && (f.pede || f.quem.includes("cortana"))), executor: { id: doSetor(r.id), nome, tipo: "codigo", cerebros: [], chama: [], faz, ...estado } as Executor };
  });
  const executores: Executor[] = [
    { id: "cortana", nome: "Cortana", tipo: "agente", cerebros: ["claude"], chama: ["pesquisa", "nutricao", ...codigos.filter((c) => c.pedem).map((c) => c.executor.id)], situacao: "ativo", como: "Trabalha quando você fala com ela e no resumo da manhã.",
      faz: "A agente principal. Entende o pedido, decide o que usar e responde. Não tem terminal, navegador nem acesso livre aos arquivos." },
    { id: "pesquisa", nome: "Pesquisa", tipo: "agente", cerebros: ["claude"], chama: [], situacao: "ativo", como: "Trabalha quando a Cortana manda uma pergunta.",
      faz: "Um Claude separado, que só busca e lê páginas. Recebe apenas a pergunta: não vê a conversa, a agenda nem o seu perfil." },
    { id: "nutricao", nome: "Nutrição", tipo: "agente", cerebros: [claude(a.modeloDaNutricao)], chama: [], ...deNutricao,
      faz: "Um Claude separado, sem ferramentas e em esforço baixo. Recebe só a frase e a lista de alimentos." },
    ...codigos.map((c) => c.executor),
    { id: "voz", nome: "Voz", tipo: "voz", cerebros: ["parakeet", "whisper", "kokoro", "chamado"], chama: [], situacao: voz.parakeet || voz.whisper || voz.falaInstalada || voz.chamado ? "ativo" : "parado", como: "Trabalha com a escuta, o microfone ou a voz ligados.",
      faz: "Modelos de IA que só ouvem e falam, neste computador. Não entendem o pedido nem decidem: quem faz isso é a Cortana." },
  ];
  return { cerebros, executores, areas: pronto };
}

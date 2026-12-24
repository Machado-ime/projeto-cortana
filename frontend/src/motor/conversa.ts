// A CONVERSA: regras puras, sem tela e sem rede. O motor guarda tudo e manda a
// situação a cada mudança; aqui só se somam as mensagens a caminho.

import { chave, maisDias, maiuscula, porExtenso, type Roteiro } from "./tarefas";

/** Um compromisso novo, que só existe depois que o usuário salva na Google Agenda. */
export type Compromisso = { titulo: string; quando: string; local: string; conflitos: string[]; livres?: string[]; conferido: boolean; motivo?: string; link: string };
export type Mensagem = { id: string; de: "voce" | "cortana" | "aviso"; texto: string; hora: number; compromisso?: Compromisso; anexo?: { nome: string }; direto?: string; falha?: string };
/** Uma conversa guardada. `trecho` é onde a busca achou o que procurava. */
export type Antiga = { id: string; titulo: string; fim: number; quantas: number; trecho?: string };
export type Execucao = { id: string; texto: string; atividade: string };
/** `atencao`: por que este pedido merece mais cuidado que os comuns. `itens`: várias mudanças, cada uma com a sua caixa. */
export type Pedido = { id: string; titulo: string; detalhe: string; expira: number; atencao?: string; itens?: string[] };
/** O que acontece agora e o próximo compromisso, lidos da agenda. */
export type Dia = { lido: boolean; atual?: { titulo: string; ate: number }; proximo?: { titulo: string; de: number } };
type JanelaDoPlano = { uso: number; volta: number }; // por cento; quando renova
export type Plano = { cinco?: JanelaDoPlano; semana?: JanelaDoPlano; lido: number };
/** Lembrete que chegou, vencimento ou compromisso perto, plano no fim ou falha ao conferir, ainda sem resposta. */
export type Aviso = { id: string; tipo: "tarefa" | "vencimento" | "compromisso" | "plano" | "email" | "falha"; numero?: number; texto: string; hora: number };
/** `manter`: das mensagens que a tela já tem, o trecho que continua valendo; `mensagens` vem depois dele. `versao`: a da página que está publicada. */
export type EstadoDoMotor = { mensagens: Mensagem[]; manter?: [de: number, ate: number]; versao?: string; execucao: Execucao | null; pedidos: Pedido[]; avisos: Aviso[]; modelo: string; openproject?: "ausente" | "desligado" | "ligando" | "ligado"; openprojectSemUso?: number; dia?: Dia; roteiros?: Roteiro[]; plano?: Plano };
/** O que vai além do texto: um arquivo, ou o pedido para o Claude responder mesmo que o código saiba. */
export type Extras = { anexo?: { nome: string; dados: string }; direto?: false };
/** `espera`: ainda não saiu, porque ela responde outra coisa ou a rede caiu; vai sozinha. `vezes`: quantas já falhou. `erro`: o motor recusou. */
export type Pendente = { chave: string; texto: string; hora: number; espera?: true; vezes?: number; erro?: string; extras?: Extras };
export type Conversa = EstadoDoMotor & { carregada: boolean; pendentes: Pendente[] };

export const conversaVazia: Conversa = { carregada: false, mensagens: [], execucao: null, pedidos: [], avisos: [], modelo: "", pendentes: [] };

export type Acontecimento =
  | { tipo: "estado"; estado: EstadoDoMotor }
  | { tipo: "parcial"; execucao: Execucao }
  | { tipo: "enviar"; chave: string; texto: string; hora: number; extras?: Extras }
  | { tipo: "saiu"; chave: string }
  | { tipo: "envio-falhou"; chave: string; erro: string; espera?: boolean }
  | { tipo: "descartar"; chave: string }
  | { tipo: "sair" };

export function avancar(c: Conversa, a: Acontecimento): Conversa {
  const mudar = (chave: string, como: (p: Pendente) => Pendente) => ({ ...c, pendentes: c.pendentes.map((p) => (p.chave === chave ? como(p) : p)) });
  switch (a.tipo) {
    case "estado": {
      const { manter: [de, ate] = [0, 0], ...novo } = a.estado;
      const mensagens = [...c.mensagens.slice(de, ate), ...novo.mensagens]; // as que ficam são os mesmos objetos: a tela não as monta de novo
      // O que já foi gravado deixa de estar a caminho.
      return { ...novo, mensagens, carregada: true, pendentes: c.pendentes.filter((p) => !mensagens.some((m) => m.id === p.chave)) };
    }
    case "parcial": // pedaço de uma resposta que já terminou não reabre nada
      return c.execucao?.id === a.execucao.id ? { ...c, execucao: a.execucao } : c;
    case "enviar":
      if (c.mensagens.some((m) => m.id === a.chave)) return c;
      return { ...c, pendentes: [...c.pendentes.filter((p) => p.chave !== a.chave), { chave: a.chave, texto: a.texto, hora: a.hora, espera: true, ...(a.extras && { extras: a.extras }) }] };
    case "saiu": return mudar(a.chave, (p) => ({ ...p, espera: undefined }));
    case "envio-falhou": return mudar(a.chave, (p) => (a.espera ? { ...p, espera: true, vezes: (p.vezes ?? 0) + 1 } : { ...p, espera: undefined, erro: a.erro }));
    case "sair": return conversaVazia; // aparelho sem autorização não guarda a conversa na tela
    case "descartar": return { ...c, pendentes: c.pendentes.filter((p) => p.chave !== a.chave) };
  }
}

/** Um lembrete também é "aviso", mas vem do sino, e não da resposta. */
const ultima = (mensagens: Mensagem[]) => mensagens.findLast((m) => !/^(tarefa|vencimento|compromisso|plano|falha)-/.test(m.id));

/** A resposta mais recente falhou? */
export function ultimaFalhou(mensagens: Mensagem[]): boolean {
  return ultima(mensagens)?.de === "aviso";
}

/** O id da última pergunta, se a resposta dela falhou e ela pode ser repetida. */
export function paraRepetir(mensagens: Mensagem[]): string | undefined {
  return ultima(mensagens)?.falha ? mensagens.findLast((m) => m.de === "voce")?.id : undefined;
}

/** O dia, para separar a conversa: a hora fica em cada mensagem. */
export function tituloDoDia(ms: number, agora: Date): string {
  const dia = chave(new Date(ms)), hoje = chave(agora), ano = dia.slice(0, 4);
  return dia === hoje ? "Hoje" : dia === maisDias(hoje, -1) ? "Ontem" : maiuscula(porExtenso(dia)) + (ano === hoje.slice(0, 4) ? "" : ` de ${ano}`);
}

/** Para copiar: o texto costuma ir para um e-mail ou para o WhatsApp, que não entendem as marcas. */
export function semMarcas(texto: string): string {
  return texto.replace(/^\s*```.*$\n?/gm, "").replace(/^#{1,6}\s+/gm, "").replace(/\*\*(?=\S)([^\n]+?)\*\*/g, "$1").replace(/`([^`\n]+)`/g, "$1")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)").trim();
}

/** Por onde começar, quando a conversa está parada. As que terminam em espaço são para ele completar. */
export function sugestoes(agora: Date): { nome: string; texto: string }[] {
  const dia = agora.getHours() >= 19 ? "amanhã" : "hoje";
  return [
    { nome: `O que eu tenho ${dia}?`, texto: `O que eu tenho ${dia}?` },
    { nome: dia === "hoje" ? "Me organiza" : "Organizar amanhã", texto: dia === "hoje" ? "Me organiza" : "Me organiza para amanhã" },
    { nome: "Nova tarefa", texto: "Adiciona a tarefa " },
    { nome: "Anotar o que comi", texto: "Comi " },
    { nome: "Notícias", texto: "Quais são as notícias de hoje?" },
  ];
}

/** Com um pedido de aprovação aberto, o que ele escreve é sobre o pedido: um sim, um não ou o que mudar nele. */
export function sobreOPedido(texto: string): "sim" | "nao" | "corrigir" {
  const t = texto.normalize("NFD").replace(/[^\p{L} ]/gu, "").trim().toLowerCase();
  if (/^(s|sim|ok|okay|claro|certo|isso|isso mesmo|beleza|blz|pode|pode sim|pode ser|aprovo|aprova|aprovado|confirmo|confirma|confirmado)$/.test(t)) return "sim";
  return /^(n|nao|nega|negar|negado|cancela|cancelar|deixa|deixa pra la|esquece|nao precisa|nao quero)$/.test(t) ? "nao" : "corrigir";
}

/** "Concluir: [3] Relatório": no pedido, o número é só das ferramentas. */
export const semNumero = (texto: string) => texto.replace(/^((?:\p{L}+: )?)\[\d+\] /u, "$1");

/** O botão só abre a Google Agenda, seja qual for o endereço recebido. */
export function abreAGoogleAgenda(link: string): boolean {
  return link.startsWith("https://calendar.google.com/calendar/render?");
}

// As Skills que podem ser chamadas com "/". O motor confere de novo.
const SKILLS = new Set([
  "google_calendar", "google_calendar_daily_brief", "google_calendar_free_up_time", "google_calendar_group_scheduler",
  "resumo_da_manha", "tarefas", "noticias", "pesquisa_com_fontes",
]);

/** Diz se o texto é um comando com "/" que não existe. */
export function comandoBarrado(texto: string): boolean {
  const comando = texto.trim().match(/^\/(\S*)/);
  return comando !== null && !SKILLS.has(comando[1].replaceAll("-", "_"));
}

// O que a Cortana está fazendo, pelo nome da ferramenta em uso.
const ATIVIDADES: Record<string, string> = {
  ler_guia: "Lendo o guia", ler_agenda: "Lendo a agenda", dados_da_manha: "Lendo agenda, tarefas, vencimentos e clima", ler_noticias: "Buscando notícias", previsao_do_tempo: "Vendo a previsão do tempo",
  preparar_compromisso: "Preparando o compromisso", pesquisar: "Pesquisando na web",
  guardar_memoria: "Preparando a memória", esquecer_memoria: "Preparando a memória",
};
export function nomeDaAtividade(atividade: string): string {
  if (!atividade) return "Pensando";
  return ATIVIDADES[atividade] ?? (/^[a-z_]+$/.test(atividade) ? "Consultando o Meal Planner" : atividade);
}

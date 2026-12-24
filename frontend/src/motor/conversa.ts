// A CONVERSA: regras puras, sem tela e sem rede. O motor guarda tudo e manda a
// situação inteira a cada mudança; aqui só se somam as mensagens a caminho.

import type { Roteiro } from "./tarefas";

/** Um compromisso novo, que só existe depois que o usuário salva na Google Agenda. */
export type Compromisso = { titulo: string; quando: string; local: string; conflitos: string[]; livres?: string[]; conferido: boolean; motivo?: string; link: string };
export type Mensagem = { id: string; de: "voce" | "cortana" | "aviso"; texto: string; hora: number; compromisso?: Compromisso; anexo?: { nome: string }; direto?: string; falha?: string };
/** Uma conversa guardada. `trecho` é onde a busca achou o que procurava. */
export type Antiga = { id: string; titulo: string; fim: number; quantas: number; trecho?: string };
export type Execucao = { id: string; texto: string; atividade: string };
/** `atencao`: por que este pedido merece mais cuidado que os comuns. */
export type Pedido = { id: string; titulo: string; detalhe: string; expira: number; atencao?: string };
/** O que acontece agora e o próximo compromisso, lidos da agenda. */
export type Dia = { lido: boolean; atual?: { titulo: string; ate: number }; proximo?: { titulo: string; de: number } };
type JanelaDoPlano = { uso: number; volta: number }; // por cento; quando renova
export type Plano = { cinco?: JanelaDoPlano; semana?: JanelaDoPlano; lido: number };
/** Lembrete que chegou, vencimento ou compromisso perto, plano no fim ou falha ao conferir, ainda sem resposta. */
export type Aviso = { id: string; tipo: "tarefa" | "vencimento" | "compromisso" | "plano" | "email" | "falha"; numero?: number; texto: string; hora: number };
export type EstadoDoMotor = { mensagens: Mensagem[]; execucao: Execucao | null; pedidos: Pedido[]; avisos: Aviso[]; modelo: string; openproject?: "ausente" | "desligado" | "ligando" | "ligado"; dia?: Dia; roteiros?: Roteiro[]; plano?: Plano };
/** O que vai além do texto: um arquivo, ou o pedido para o Claude responder mesmo que o código saiba. */
export type Extras = { anexo?: { nome: string; dados: string }; direto?: false };
export type Pendente = { chave: string; texto: string; hora: number; erro?: string; extras?: Extras };
export type Conversa = EstadoDoMotor & { carregada: boolean; pendentes: Pendente[] };

export const conversaVazia: Conversa = { carregada: false, mensagens: [], execucao: null, pedidos: [], avisos: [], modelo: "", pendentes: [] };

export type Acontecimento =
  | { tipo: "estado"; estado: EstadoDoMotor }
  | { tipo: "parcial"; execucao: Execucao }
  | { tipo: "enviar"; chave: string; texto: string; hora: number; extras?: Extras }
  | { tipo: "envio-falhou"; chave: string; erro: string }
  | { tipo: "descartar"; chave: string }
  | { tipo: "sair" };

export function avancar(c: Conversa, a: Acontecimento): Conversa {
  switch (a.tipo) {
    case "estado": // o que já foi gravado deixa de estar a caminho
      return { ...a.estado, carregada: true, pendentes: c.pendentes.filter((p) => !a.estado.mensagens.some((m) => m.id === p.chave)) };
    case "parcial": // pedaço de uma resposta que já terminou não reabre nada
      return c.execucao?.id === a.execucao.id ? { ...c, execucao: a.execucao } : c;
    case "enviar":
      if (c.mensagens.some((m) => m.id === a.chave)) return c;
      return { ...c, pendentes: [...c.pendentes.filter((p) => p.chave !== a.chave), { chave: a.chave, texto: a.texto, hora: a.hora, ...(a.extras && { extras: a.extras }) }] };
    case "envio-falhou":
      return { ...c, pendentes: c.pendentes.map((p) => (p.chave === a.chave ? { ...p, erro: a.erro } : p)) };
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
  ler_guia: "Lendo o guia", ler_agenda: "Lendo a agenda", dados_da_manha: "Lendo agenda, tarefas e clima", ler_noticias: "Buscando notícias",
  preparar_compromisso: "Preparando o compromisso", pesquisar: "Pesquisando na web", listar_tarefas: "Lendo as tarefas", adicionar_tarefa: "Preparando a tarefa", concluir_tarefa: "Preparando a tarefa",
  reabrir_tarefa: "Preparando a tarefa", guardar_memoria: "Preparando a memória", esquecer_memoria: "Preparando a memória",
};
export function nomeDaAtividade(atividade: string): string {
  if (!atividade) return "Pensando";
  return ATIVIDADES[atividade] ?? (/^[a-z_]+$/.test(atividade) ? "Consultando o Meal Planner" : atividade);
}

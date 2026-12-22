// A CONVERSA: regras puras, sem tela e sem rede. Recebe o estado atual e um
// acontecimento, e devolve o novo estado. Por ser assim, é fácil de testar.
//
// Três listas se juntam para formar o que aparece na tela:
//   historico   o que o OpenClaw já gravou (a fonte da verdade)
//   pendentes   o que você acabou de enviar e ainda não foi gravado
//   execucoes   respostas em andamento, que chegam em pedaços

import { mergeChatStreamMessage } from "@openclaw/gateway-client/browser";

export type Autor = "voce" | "cortana" | "aviso";
export type Mensagem = { id: string; autor: Autor; texto: string; hora?: number; execucao?: string };
export type Pendente = { chave: string; texto: string; hora: number; erro?: string };
export type Execucao = {
  id: string;
  situacao: "processando" | "respondendo" | "concluida" | "cancelada" | "erro";
  etapa?: string;
  bruto?: unknown;
  texto: string;
  erro?: string;
  seq: number;
};
export type Conversa = {
  carregada: boolean;
  temMais: boolean;
  historico: Mensagem[];
  chavesGravadas: string[];
  pendentes: Pendente[];
  execucoes: Execucao[];
};

export const conversaVazia: Conversa = {
  carregada: false, temMais: false, historico: [], chavesGravadas: [], pendentes: [], execucoes: [],
};

export type Acontecimento =
  | { tipo: "historico"; resposta: RespostaHistorico; reconexao: boolean; emCurso?: string }
  | { tipo: "chat"; evento: EventoChat }
  | { tipo: "enviar"; chave: string; texto: string; hora: number }
  | { tipo: "envio-falhou"; chave: string; erro: string }
  | { tipo: "descartar"; chave: string }
  | { tipo: "limpar" };

export type RespostaHistorico = {
  messages?: unknown[];
  hasMore?: boolean;
  inFlightRun?: { runId: string; text?: string } | null;
  sessionInfo?: { hasActiveRun?: boolean };
};
export type EventoChat = {
  runId: string;
  seq: number;
  state: "status" | "delta" | "final" | "aborted" | "error" | (string & {});
  phase?: string;
  message?: unknown;
  deltaText?: string;
  replace?: boolean;
  errorMessage?: string;
};

type MensagemBruta = {
  role?: string; content?: unknown; timestamp?: number; idempotencyKey?: string;
  customType?: string; display?: boolean; __openclaw?: { id?: string; runId?: string; seq?: number };
};

export function textoDe(mensagem: unknown): string {
  const conteudo = (mensagem as MensagemBruta | undefined)?.content;
  if (typeof conteudo === "string") return conteudo;
  if (!Array.isArray(conteudo)) return "";
  return conteudo.filter((p) => p?.type === "text" && typeof p.text === "string").map((p) => p.text).join("\n\n");
}

function traduzir(bruta: MensagemBruta, posicao: number): Mensagem | null {
  const autor: Autor | null =
    bruta.role === "user" ? "voce"
    : bruta.role === "assistant" ? "cortana"
    : bruta.role === "custom" && bruta.display ? "aviso"
    : null; // resultados internos de ferramentas não são conversa
  const texto = textoDe(bruta).trim();
  if (!autor || !texto) return null;
  const meta = bruta.__openclaw;
  return { id: `${meta?.id ?? "m"}:${posicao}`, autor, texto, hora: bruta.timestamp, execucao: meta?.runId };
}

const terminou = (e: Execucao) => e.situacao !== "processando" && e.situacao !== "respondendo";

export function execucaoAtiva(c: Conversa): Execucao | undefined {
  return c.execucoes.find((e) => !terminou(e));
}

function aplicarChat(c: Conversa, ev: EventoChat): Conversa {
  const atual = c.execucoes.find((e) => e.id === ev.runId);
  // Eventos repetidos ou atrasados não contam; resposta encerrada não reabre.
  if (atual && (terminou(atual) || ev.seq <= atual.seq)) return c;
  let nova: Execucao = { ...(atual ?? { id: ev.runId, situacao: "processando", texto: "" }), seq: ev.seq };

  switch (ev.state) {
    case "status":
      nova.etapa = ev.phase;
      break;
    case "delta": {
      const bruto = mergeChatStreamMessage(nova.bruto, ev);
      nova = { ...nova, bruto, texto: textoDe(bruto), situacao: "respondendo" };
      break;
    }
    case "final":
    case "aborted":
      nova.situacao = ev.state === "final" ? "concluida" : "cancelada";
      if (ev.message) nova.texto = textoDe(ev.message);
      break;
    case "error":
      nova.situacao = "erro";
      nova.erro = ev.errorMessage ?? "O agente não conseguiu responder.";
      break;
    default:
      return c;
  }
  return { ...c, execucoes: [...c.execucoes.filter((e) => e.id !== ev.runId), nova].slice(-10) };
}

function aplicarHistorico(c: Conversa, r: RespostaHistorico, reconexao: boolean, emCurso?: string): Conversa {
  const brutas = (r.messages ?? []) as MensagemBruta[];
  const chaves = brutas.flatMap((m) => (m.idempotencyKey ? [m.idempotencyKey.replace(/:user$/, "")] : []));
  let execucoes = c.execucoes;
  // Depois de uma queda, só continua "em andamento" o que o Gateway confirmar.
  if (reconexao && !r.sessionInfo?.hasActiveRun) execucoes = execucoes.filter(terminou);
  // O mesmo vale para a resposta que já estava em curso quando fizemos a pergunta.
  // Uma que começou depois da pergunta não entra: a informação seria velha para ela.
  if (r.sessionInfo?.hasActiveRun === false) execucoes = execucoes.filter((e) => terminou(e) || e.id !== emCurso);
  const viva = r.inFlightRun;
  const conhecida = viva && execucoes.find((e) => e.id === viva.runId);
  if (viva && (!conhecida || (reconexao && !terminou(conhecida)))) {
    const texto = viva.text ?? "";
    execucoes = [...execucoes.filter((e) => e.id !== viva.runId), {
      id: viva.runId, seq: conhecida?.seq ?? -1, texto, situacao: texto ? "respondendo" : "processando",
      bruto: texto ? { role: "assistant", content: [{ type: "text", text: texto }] } : undefined,
    }];
  }
  return {
    carregada: true,
    temMais: r.hasMore === true,
    historico: brutas.map(traduzir).filter((m) => m !== null),
    chavesGravadas: chaves,
    pendentes: c.pendentes.filter((p) => !chaves.includes(p.chave)),
    execucoes,
  };
}

export function avancar(c: Conversa, a: Acontecimento): Conversa {
  switch (a.tipo) {
    case "historico": return aplicarHistorico(c, a.resposta, a.reconexao, a.emCurso);
    case "chat": return aplicarChat(c, a.evento);
    case "enviar":
      return { ...c, pendentes: [...c.pendentes.filter((p) => p.chave !== a.chave), { chave: a.chave, texto: a.texto, hora: a.hora }] };
    case "envio-falhou":
      return { ...c, pendentes: c.pendentes.map((p) => (p.chave === a.chave ? { ...p, erro: a.erro } : p)) };
    case "descartar": return { ...c, pendentes: c.pendentes.filter((p) => p.chave !== a.chave) };
    case "limpar": return conversaVazia;
  }
}

/** As execuções que ainda precisam aparecer, por não estarem no histórico. */
export function execucoesVisiveis(c: Conversa): Execucao[] {
  return c.execucoes.filter((e) => {
    const gravadas = c.historico.filter((m) => m.execucao === e.id);
    if (!terminou(e)) return !(e.texto && gravadas.some((m) => m.texto === e.texto.trim()));
    if (gravadas.length > 0) return false;
    // Resposta cancelada pode ser gravada sem o número da execução.
    return !(e.texto && c.historico.slice(-4).some((m) => m.autor === "cortana" && m.texto === e.texto.trim()));
  });
}

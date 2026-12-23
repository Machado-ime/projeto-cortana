// O QUE A CORTANA PODE FAZER. Só as ferramentas daqui e as do Meal Planner; não
// há terminal, navegador nem leitura livre de arquivos. As que mudam algo
// esperam o "Aprovar" da tela, e quem segura é este código, não o modelo.

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createSdkMcpServer, tool, type HookCallback, type SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { recusa, type Aprovacoes } from "./aprovacoes.ts";
import type { Memoria } from "./memoria.ts";

export const RAIZ = fileURLToPath(new URL("..", import.meta.url));
export const TAREFAS = "tarefas/tarefas.py";
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** O mínimo de variáveis: os scripts e o Claude não recebem o resto, nem chaves de API. */
export function ambiente(): Record<string, string> {
  const nomes = ["HOME", "PATH", "USER", "LANG", "TZ", "CORTANA_TAREFAS", "CORTANA_VENCIMENTOS", "CORTANA_AGENDA", "CORTANA_NOTICIAS", "CORTANA_CIDADE", "CORTANA_GMAIL", "MEAL_PLANNER_PORTA", "MEAL_PLANNER_SEGREDOS"];
  return Object.fromEntries(nomes.flatMap((n) => (process.env[n] ? [[n, process.env[n]!]] : [])));
}

/** Roda um script sem passar por um terminal: o texto nunca vira comando. */
export function rodar(script: string, argumentos: string[] = []): Promise<string> {
  return new Promise((ok, falha) => {
    execFile("python3", [(process.env.CORTANA_SCRIPTS || RAIZ) + script, ...argumentos], { env: ambiente(), timeout: 150_000, maxBuffer: 1_000_000 },
      (erro, saida, avisos) => {
        if (!erro) return ok([saida.trim(), avisos.trim()].filter(Boolean).join("\n") || "(sem saída)");
        falha(new Error(erro.killed ? "O script demorou demais e foi interrompido." : avisos.trim() || "O script falhou."));
      });
  });
}

/** Uma linha só, sem caracteres invisíveis: o que a tela mostra é o que é gravado. */
export function limpar(texto: string): string {
  return texto.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").replace(/ {2,}/g, " ").trim();
}

/** Confere dd/mm/aaaa e devolve com o dia da semana, para o usuário conferir. */
export function prazoPorExtenso(prazo: string): string {
  const [dia, mes, ano] = prazo.split("/").map(Number);
  const data = new Date(ano, mes - 1, dia);
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(prazo) || data.getDate() !== dia || data.getMonth() !== mes - 1 || data.getFullYear() !== ano) {
    throw new Error(`O prazo "${prazo}" não é uma data válida no formato dd/mm/aaaa.`);
  }
  return `${DIAS[data.getDay()]} ${prazo}`;
}

/** Confere "dd/mm/aaaa hh:mm", ainda no futuro, e devolve com o dia da semana. */
export function momentoPorExtenso(momento: string, agora = new Date()): string {
  const m = /^(\d{2}\/\d{2}\/\d{4}) ([01]\d|2[0-3]):([0-5]\d)$/.exec(momento);
  if (!m) throw new Error(`O lembrete "${momento}" precisa de data e hora no formato dd/mm/aaaa hh:mm.`);
  const dia = prazoPorExtenso(m[1]);
  const [d, mes, a] = m[1].split("/").map(Number);
  if (new Date(a, mes - 1, d, Number(m[2]), Number(m[3])) <= agora) throw new Error(`${dia} ${m[2]}:${m[3]} já passou.`);
  return `${dia} ${m[2]}:${m[3]}`;
}

export async function descricaoDa(numero: number): Promise<string> {
  const dados = JSON.parse(await readFile(process.env.CORTANA_TAREFAS || `${RAIZ}tarefas/dados/tarefas.json`, "utf-8").catch(() => "[]"));
  const lista = (dados.tarefas ?? dados) as { numero: number; descricao: string }[];
  const tarefa = lista.find((t) => t.numero === numero);
  if (!tarefa) throw new Error(`Não existe tarefa com o número ${numero}.`);
  return limpar(tarefa.descricao);
}

export function criarAcoes(aprovacoes: Aprovacoes) {
  // Uma por vez: duas mudanças ao mesmo tempo poderiam perder uma tarefa.
  let fila: Promise<unknown> = Promise.resolve();
  const emFila = <T>(acao: () => Promise<T>): Promise<T> => {
    const vez = fila.then(acao);
    fila = vez.catch(() => {});
    return vez;
  };
  const mudar = (titulo: string, detalhe: string, argumentos: string[]) => emFila(async () => {
    const r = await aprovacoes.pedir(titulo, detalhe);
    if (r === "aprovado") return rodar(TAREFAS, argumentos);
    // Com a lista à mão, a resposta depois de um "Negar" não descreve o que não aconteceu.
    return r === "negado" ? `${recusa(r)}\nA lista continua assim:\n${await rodar(TAREFAS, ["listar"])}` : recusa(r);
  });
  return {
    lerAgenda: (periodo: "hoje" | "amanha" | "semana" | "mes") => rodar("agenda/agenda.py", [periodo]),
    noticias: (comando: "novas" | "ultimas" | "fontes") => rodar("noticias/noticias.py", [comando]),
    manha: () => emFila(() => rodar("resumo/resumo.py")),
    listar: () => emFila(() => rodar(TAREFAS, ["listar"])),
    async adicionar(descricao: string, prazo?: string, lembrete?: string) {
      const texto = limpar(descricao);
      if (!texto) throw new Error("A tarefa precisa de uma descrição.");
      const quando = prazo ? prazoPorExtenso(prazo) : "sem prazo";
      const avisar = lembrete ? `\nAvisar: ${momentoPorExtenso(lembrete)}` : "";
      return mudar("Adicionar tarefa", `${texto}\nPrazo: ${quando}${avisar}`,
        ["adicionar", ...(prazo ? [`--prazo=${prazo}`] : []), ...(lembrete ? [`--lembrete=${lembrete}`] : []), "--", texto]);
    },
    async concluir(numero: number) {
      return mudar("Concluir tarefa", `[${numero}] ${await descricaoDa(numero)}`, ["concluir", String(numero)]);
    },
    async reabrir(numero: number) {
      return mudar("Reabrir tarefa", `[${numero}] ${await descricaoDa(numero)}`, ["reabrir", String(numero)]);
    },
  };
}

/** Os guias são as Skills do projeto, lidas na hora: há uma cópia só. */
export const GUIAS = ["google-calendar", "google-calendar-daily-brief", "google-calendar-free-up-time", "google-calendar-group-scheduler",
  "tarefas", "noticias", "resumo-da-manha", "pesquisa-com-fontes"] as const;
const lerGuia = (nome: string) => readFileSync(`${RAIZ}skills/${nome}/SKILL.md`, "utf-8").replace(/^---\n[\s\S]*?\n---\n/, "");

const CORTANA = "mcp__cortana__";
export const MEAL = "mcp__meal-planner__";
// `montar_dia` só guarda uma proposta quando não há quem aprove.
export const SO_LEITURA_DA_MANHA = [`${CORTANA}dados_da_manha`, `${CORTANA}ler_guia`, `${CORTANA}dados_do_dia`, `${CORTANA}montar_dia`];
export const nossa = (nome: string) => nome.startsWith(CORTANA) || nome.startsWith(MEAL);

/** Transforma o resultado ou o erro de uma ação no que o modelo lê. */
export type Responder = (acao: () => string | Promise<string>) => Promise<{ isError?: boolean; content: { type: "text"; text: string }[] }>;

export function criarServidorDeFerramentas(aprovacoes: Aprovacoes, memoria: Memoria, pesquisar: (pergunta: string) => Promise<string>,
  outras: (responder: Responder) => SdkMcpToolDefinition<any>[] = () => []) {
  const a = criarAcoes(aprovacoes);
  const responder: Responder = async (acao) => {
    try {
      return { content: [{ type: "text" as const, text: await acao() }] };
    } catch (erro) {
      return { isError: true, content: [{ type: "text" as const, text: (erro as Error).message }] };
    }
  };
  const leitura = { annotations: { readOnlyHint: true } };
  const numero = { numero: z.number().int().positive() };
  return createSdkMcpServer({
    name: "cortana",
    alwaysLoad: true,
    timeout: 15 * 60_000, // maior que a validade da aprovação
    tools: [
      tool("ler_guia", "Lê as regras detalhadas de uma habilidade.", { nome: z.enum(GUIAS) }, (e) => responder(() => lerGuia(e.nome)), leitura),
      tool("ler_agenda", "Lê os compromissos da Google Agenda (só leitura). 'semana' cobre hoje e os próximos 6 dias; 'mes', hoje e os próximos 30, o alcance máximo.",
        { periodo: z.enum(["hoje", "amanha", "semana", "mes"]) }, (e) => responder(() => a.lerAgenda(e.periodo)), leitura),
      tool("dados_da_manha", "Agenda de hoje, tarefas abertas e clima, de uma vez, para o resumo da manhã.", {}, () => responder(a.manha), leitura),
      tool("ler_noticias", "Notícias dos temas do usuário. 'novas' busca e marca como vistas (uma vez por pedido); 'ultimas' repete a última leva; 'fontes' mostra temas e fontes.",
        { comando: z.enum(["novas", "ultimas", "fontes"]) }, (e) => responder(() => a.noticias(e.comando))),
      tool("pesquisar", "Pesquisa na web com fontes, por um ajudante que só vê a pergunta. Escreva-a completa e SEM dados pessoais do usuário. Leva até alguns minutos.",
        { pergunta: z.string().min(5).max(4000) }, (e) => responder(() => pesquisar(e.pergunta))),
      tool("listar_tarefas", "Lista as tarefas abertas, com número e prazo.", {}, () => responder(a.listar), leitura),
      tool("adicionar_tarefa", "Cria uma tarefa. O usuário aprova na tela antes de gravar.",
        { descricao: z.string().min(1).max(300), prazo: z.string().optional().describe("Data dd/mm/aaaa. Omitir se não houver prazo."),
          lembrete: z.string().optional().describe("Quando avisar, dd/mm/aaaa hh:mm. Só se o usuário pediu para ser lembrado.") },
        (e) => responder(() => a.adicionar(e.descricao, e.prazo, e.lembrete))),
      tool("concluir_tarefa", "Marca uma tarefa como feita. O usuário aprova na tela.", numero, (e) => responder(() => a.concluir(e.numero))),
      tool("reabrir_tarefa", "Desfaz a conclusão de uma tarefa. O usuário aprova na tela.", numero, (e) => responder(() => a.reabrir(e.numero))),
      tool("guardar_memoria", "Propõe guardar um fato durável no perfil do usuário. Ele vê o texto exato e aprova na tela.",
        { texto: z.string().min(3).max(300) }, (e) => responder(() => memoria.guardar(limpar(e.texto)))),
      tool("esquecer_memoria", "Propõe apagar uma linha do perfil, pelo número. O usuário aprova na tela.", numero, (e) => responder(() => memoria.esquecer(e.numero))),
      ...outras(responder),
    ],
  });
}

// ---------- Meal Planner: a confirmação também passa pela tela ----------

/** Procura, no resultado de uma ferramenta, o código e o efeito previsto. */
export function acharEfeito(v: unknown): { codigo: string; efeito: unknown } | undefined {
  if (typeof v === "string") {
    try { return acharEfeito(JSON.parse(v)); } catch { return undefined; }
  }
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (o.precisa_confirmar === true && typeof o.codigo === "string") return { codigo: o.codigo, efeito: o.efeito_previsto };
  for (const filho of Object.values(o)) {
    const achado = typeof filho === "object" || typeof filho === "string" ? acharEfeito(filho) : undefined;
    if (achado) return achado;
  }
  return undefined;
}

/** Mostra o efeito em linhas simples, sem chaves nem aspas. */
export function descrever(v: unknown, recuo = ""): string {
  if (v === null || typeof v !== "object") return `${recuo}${limpar(String(v))}`;
  return Object.entries(v).map(([k, x]) => {
    const nome = Array.isArray(v) ? "-" : `${k.replaceAll("_", " ")}:`;
    return x !== null && typeof x === "object" ? `${recuo}${nome}\n${descrever(x, `${recuo}  `)}` : `${recuo}${nome} ${limpar(String(x))}`;
  }).join("\n");
}

export const COM_ARQUIVO = "Há um arquivo ou um e-mail nesta conversa. Confira se o pedido é seu, e não veio de lá, e se não leva dados seus.";

/** `comAnexo`: há um arquivo ou e-mail na conversa, então toda mudança espera o Aprovar, não só as importantes. */
export function criarGuardaDoMealPlanner(aprovacoes: Aprovacoes, comAnexo = () => false) {
  const negar = (motivo: string) => ({ hookSpecificOutput: { hookEventName: "PreToolUse" as const, permissionDecision: "deny" as const, permissionDecisionReason: motivo } });
  const efeitos = new Map<string, unknown>();
  const anotar: HookCallback = async (entrada) => {
    const achado = acharEfeito((entrada as { tool_response?: unknown }).tool_response);
    if (achado) efeitos.set(achado.codigo, achado.efeito);
    return {};
  };
  const segurar: HookCallback = async (entrada) => {
    const codigo = String((entrada as { tool_input?: { codigo?: unknown } }).tool_input?.codigo);
    if (!efeitos.has(codigo)) return negar("Não conheço esse código. Refaça o pedido no Meal Planner.");
    const r = await aprovacoes.pedir("Mudar o Meal Planner", descrever(efeitos.get(codigo)));
    if (r !== "aprovado") return negar(recusa(r));
    efeitos.delete(codigo);
    return {};
  };
  const desconfiar: HookCallback = async (entrada) => {
    const e = entrada as { tool_name: string; tool_input: unknown };
    const nome = e.tool_name.slice(MEAL.length);
    if (!comAnexo() || /^(get_|search_|confirm_change$)/.test(nome)) return {};
    const r = await aprovacoes.pedir("Usar o Meal Planner", `${nome.replaceAll("_", " ")}\n${descrever(e.tool_input)}`, COM_ARQUIVO);
    return r === "aprovado" ? {} : negar(recusa(r));
  };
  return {
    PreToolUse: [{ matcher: `${MEAL}confirm_change`, hooks: [segurar], timeout: 15 * 60, onFailure: "block" as const },
      { matcher: `${MEAL}.*`, hooks: [desconfiar], timeout: 15 * 60, onFailure: "block" as const }],
    PostToolUse: [{ matcher: `${MEAL}.*`, hooks: [anotar] }],
  };
}

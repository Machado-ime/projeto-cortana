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
import type { Leitor } from "./nutricionista.ts";

export const RAIZ = fileURLToPath(new URL("..", import.meta.url));
export const TAREFAS = "tarefas/tarefas.py";
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** O mínimo de variáveis: os scripts e o Claude não recebem o resto, nem chaves de API. */
export function ambiente(): Record<string, string> {
  const nomes = ["HOME", "PATH", "USER", "LANG", "TZ", "CORTANA_TAREFAS", "CORTANA_VENCIMENTOS", "CORTANA_AGENDA", "CORTANA_NOTICIAS", "CORTANA_CIDADE", "CORTANA_GMAIL", "CORTANA_AGENDA_GOOGLE", "MEAL_PLANNER_PORTA", "MEAL_PLANNER_SEGREDOS"];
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

export async function descricaoDa(numero: number): Promise<string> {
  const dados = JSON.parse(await readFile(process.env.CORTANA_TAREFAS || `${RAIZ}tarefas/dados/tarefas.json`, "utf-8").catch(() => "[]"));
  const lista = (dados.tarefas ?? dados) as { numero: number; descricao: string }[];
  const tarefa = lista.find((t) => t.numero === numero);
  if (!tarefa) throw new Error(`Não existe tarefa com o número ${numero}.`);
  return limpar(tarefa.descricao);
}

/** Os guias são as Skills do projeto, lidas na hora: há uma cópia só. */
export const GUIAS = ["google-calendar", "google-calendar-daily-brief", "google-calendar-free-up-time", "google-calendar-group-scheduler",
  "tarefas", "esvaziar-a-cabeca", "noticias", "resumo-da-manha", "pesquisa-com-fontes"] as const;
const lerGuia = (nome: string) => readFileSync(`${RAIZ}skills/${nome}/SKILL.md`, "utf-8").replace(/^---\n[\s\S]*?\n---\n/, "");

const CORTANA = "mcp__cortana__";
export const MEAL = "mcp__meal-planner__";
// `montar_dia` só guarda uma proposta quando não há quem aprove.
export const SO_LEITURA_DA_MANHA = [`${CORTANA}dados_da_manha`, `${CORTANA}ler_guia`, `${CORTANA}dados_do_dia`, `${CORTANA}montar_dia`];
export const nossa = (nome: string) => nome.startsWith(CORTANA) || nome.startsWith(MEAL);

/** Transforma o resultado ou o erro de uma ação no que o modelo lê. */
export type Responder = (acao: () => string | Promise<string>) => Promise<{ isError?: boolean; content: { type: "text"; text: string }[] }>;

export function criarServidorDeFerramentas(memoria: Memoria, pesquisar: (pergunta: string) => Promise<string>,
  outras: (responder: Responder) => SdkMcpToolDefinition<any>[] = () => []) {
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
        { periodo: z.enum(["hoje", "amanha", "semana", "mes"]) }, (e) => responder(() => rodar("agenda/agenda.py", [e.periodo])), leitura),
      tool("dados_da_manha", "Agenda de hoje, tarefas abertas, lembretes de hoje, vencimentos em 7 dias e clima, de uma vez, para o resumo da manhã.", {}, () => responder(() => rodar("resumo/resumo.py")), leitura),
      tool("previsao_do_tempo", "Previsão de hoje e dos próximos 6 dias, na cidade que o usuário configurou.", {}, () => responder(() => rodar("resumo/resumo.py", ["clima", "semana"])), leitura),
      tool("ler_noticias", "Notícias dos temas do usuário. 'novas' busca e marca como vistas (uma vez por pedido); 'ultimas' repete a última leva; 'fontes' mostra temas e fontes.",
        { comando: z.enum(["novas", "ultimas", "fontes"]) }, (e) => responder(() => rodar("noticias/noticias.py", [e.comando]))),
      tool("pesquisar", "Pesquisa na web com fontes, por um ajudante que só vê a pergunta. Escreva-a completa e SEM dados pessoais do usuário. Leva até alguns minutos.",
        { pergunta: z.string().min(5).max(4000) }, (e) => responder(() => pesquisar(e.pergunta))),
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

/** `comAnexo`: há um arquivo ou e-mail na conversa, então toda mudança espera o Aprovar, não só as importantes.
 *  `lerRefeicao`: o agente de Nutrição, que lê a frase antes de ela virar ficha. */
export function criarGuardaDoMealPlanner(aprovacoes: Aprovacoes, comAnexo = () => false, lerRefeicao?: Leitor) {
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
  const desconfiar: HookCallback = async (entrada, _, { signal }) => {
    const e = entrada as { tool_name: string; tool_input: Record<string, unknown> };
    const nome = e.tool_name.slice(MEAL.length);
    if (comAnexo() && !/^(get_|search_|confirm_change$)/.test(nome)) {
      const r = await aprovacoes.pedir("Usar o Meal Planner", `${nome.replaceAll("_", " ")}\n${descrever(e.tool_input)}`, COM_ARQUIVO);
      if (r !== "aprovado") return negar(recusa(r));
    }
    if (nome !== "log_food") return {};
    const { interpretacao: _dela, ...pedido } = e.tool_input; // o número é sempre o daqui, nunca o que o modelo escrever
    const { texto, data, refeicao } = pedido as { texto: string; data?: string; refeicao?: string };
    // Se o agente falhar, a Nutrição lê a frase por regras; se ela estiver desligada, a própria ferramenta diz.
    const { interpretacao } = await lerRefeicao?.({ texto, data, refeicao }, "cortana", signal).catch(() => undefined) ?? {};
    return { hookSpecificOutput: { hookEventName: "PreToolUse" as const, permissionDecision: "allow" as const, updatedInput: { ...pedido, ...(interpretacao && { interpretacao }) } } };
  };
  return {
    PreToolUse: [{ matcher: `${MEAL}confirm_change`, hooks: [segurar], timeout: 15 * 60, onFailure: "block" as const },
      { matcher: `${MEAL}.*`, hooks: [desconfiar], timeout: 15 * 60, onFailure: "block" as const }],
    PostToolUse: [{ matcher: `${MEAL}.*`, hooks: [anotar] }],
  };
}

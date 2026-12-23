// O OPENPROJECT é outro programa, neste computador: a Cortana só o liga, desliga
// e fala com ele pela API. Ler é livre; criar espera o "Aprovar" da tela.
// O código dele não entra neste projeto. Instalar: ver LEIA-ME.md.

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { recusa, type Aprovacoes } from "./aprovacoes.ts";
import { limpar, prazoPorExtenso, type Responder } from "./ferramentas.ts";

export type Situacao = "ausente" | "desligado" | "ligando" | "ligado";

export const ATIVIDADES_DO_OPENPROJECT: Record<string, string> = {
  listar_projetos: "Lendo o OpenProject", listar_tarefas_do_projeto: "Lendo o OpenProject",
  criar_tarefa_no_projeto: "Preparando a tarefa do projeto", ligar_openproject: "Ligando o OpenProject",
};

const systemctl = (...argumentos: string[]) => new Promise<{ certo: boolean; texto: string }>((ok) => {
  execFile("systemctl", ["--user", ...argumentos], { timeout: 90_000 }, (erro, saida, falha) => ok({ certo: !erro, texto: (saida || falha).trim() }));
});

type Item = Record<string, any>;
const data = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const paraIso = (d: string) => { prazoPorExtenso(d); return d.split("/").reverse().join("-"); };

export class OpenProject {
  private endereco: string;
  private arquivo: string;
  private controlar: typeof systemctl;

  constructor({ endereco = "http://localhost:5200", arquivo = `${homedir()}/openproject/token`, controlar = systemctl } = {}) {
    this.endereco = endereco;
    this.arquivo = arquivo;
    this.controlar = controlar;
  }

  private chave(): string {
    try { return readFileSync(this.arquivo, "utf-8").trim(); } catch { return ""; }
  }

  async situacao(): Promise<Situacao> {
    if (!this.chave()) return "ausente";
    const { texto } = await this.controlar("is-active", "openproject");
    if (texto !== "active" && texto !== "activating") return "desligado";
    const pronto = await fetch(`${this.endereco}/health_checks/default`, { signal: AbortSignal.timeout(5_000) }).then((r) => r.ok, () => false);
    return pronto ? "ligado" : "ligando";
  }

  async mudar(acao: "ligar" | "desligar"): Promise<void> {
    if (!this.chave()) throw new Error("O OpenProject não está instalado neste computador.");
    const r = await this.controlar(acao === "ligar" ? "start" : "stop", "openproject");
    if (!r.certo) throw new Error(`Não consegui ${acao} o OpenProject.`);
  }

  private async pedir(caminho: string, corpo?: object): Promise<Item> {
    const s = await this.situacao();
    if (s === "ausente") throw new Error("O OpenProject não está instalado neste computador.");
    if (s !== "ligado") throw new Error(s === "ligando" ? "O OpenProject ainda está ligando. Leva cerca de dois minutos." : "O OpenProject está desligado. Dá para ligar em Projetos, no HUD, ou com ligar_openproject.");
    const r = await fetch(`${this.endereco}/api/v3/${caminho}`, {
      method: corpo ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(30_000), body: corpo && JSON.stringify(corpo),
      headers: { authorization: `Basic ${Buffer.from(`apikey:${this.chave()}`).toString("base64")}`, ...(corpo && { "content-type": "application/json" }) },
    });
    const d = await r.json().catch(() => ({})) as Item;
    if (!r.ok) throw new Error(`O OpenProject recusou: ${limpar(String(d.message ?? `erro ${r.status}`))}`);
    return d;
  }

  async projetos(): Promise<string> {
    const d = await this.pedir("projects?pageSize=200");
    return d._embedded.elements.filter((p: Item) => p.active).map((p: Item) => `[${p.id}] ${limpar(p.name)}`).join("\n") || "Nenhum projeto.";
  }

  async tarefas(projeto?: number): Promise<string> {
    // Sem filtro, a API já devolve só as abertas.
    const ordem = encodeURIComponent('[["dueDate","asc"]]');
    const d = await this.pedir(`${projeto ? `projects/${projeto}/` : ""}work_packages?pageSize=100&sortBy=${ordem}`);
    const linhas = d._embedded.elements.map((t: Item) => {
      const l = t._links;
      const partes = [l.type?.title, l.status?.title, t.dueDate ?? t.date ? `prazo ${data(t.dueDate ?? t.date)}` : "sem prazo", l.assignee?.title && `com ${l.assignee.title}`, !projeto && `projeto ${l.project?.title}`];
      return `#${t.id} ${limpar(t.subject)} (${partes.filter(Boolean).map((p) => limpar(String(p))).join(", ")})`;
    });
    if (d.total > linhas.length) linhas.push(`Mostrando ${linhas.length} de ${d.total}. O resto está em ${this.endereco}.`);
    return linhas.join("\n") || "Nenhuma tarefa aberta.";
  }

  async criar(aprovacoes: Aprovacoes, t: { projeto: number; titulo: string; descricao?: string; inicio?: string; prazo?: string }): Promise<string> {
    const titulo = limpar(t.titulo), descricao = limpar(t.descricao ?? "");
    if (!titulo) throw new Error("A tarefa precisa de um título.");
    const corpo = { subject: titulo, ...(descricao && { description: { raw: descricao } }), ...(t.inicio && { startDate: paraIso(t.inicio) }), ...(t.prazo && { dueDate: paraIso(t.prazo) }) };
    if (corpo.startDate && corpo.dueDate && corpo.startDate > corpo.dueDate) throw new Error("O início não pode ser depois do prazo.");
    const { name } = await this.pedir(`projects/${t.projeto}`);
    const r = await aprovacoes.pedir("Criar tarefa no OpenProject", [
      titulo, `Projeto: ${limpar(name)}`, ...(t.inicio ? [`Início: ${prazoPorExtenso(t.inicio)}`] : []),
      `Prazo: ${t.prazo ? prazoPorExtenso(t.prazo) : "sem prazo"}`, ...(descricao ? [`Descrição: ${descricao}`] : []),
    ].join("\n"));
    if (r !== "aprovado") return recusa(r);
    const nova = await this.pedir(`projects/${t.projeto}/work_packages`, corpo);
    return `Criada no OpenProject: #${nova.id} ${limpar(nova.subject)}, em "${limpar(name)}". Link: ${this.endereco}/work_packages/${nova.id}`;
  }
}

export const ferramentasDoOpenProject = (op: OpenProject, aprovacoes: Aprovacoes, aoLigar: () => void) => (responder: Responder) => {
  const leitura = { annotations: { readOnlyHint: true } };
  const dia = z.string().optional().describe("dd/mm/aaaa. Omitir se o usuário não disse.");
  return [
    tool("listar_projetos", "Projetos do OpenProject, com o número de cada um.", {}, () => responder(() => op.projetos()), leitura),
    tool("listar_tarefas_do_projeto", "Tarefas abertas no OpenProject, por prazo. Sem `projeto`, de todos.",
      { projeto: z.number().int().positive().optional() }, (e) => responder(() => op.tarefas(e.projeto)), leitura),
    tool("criar_tarefa_no_projeto", "Cria uma tarefa em um projeto do OpenProject. O usuário aprova na tela.",
      { projeto: z.number().int().positive().describe("Número visto em listar_projetos."), titulo: z.string().min(1).max(255), descricao: z.string().max(2000).optional(), inicio: dia, prazo: dia },
      (e) => responder(() => op.criar(aprovacoes, e))),
    tool("ligar_openproject", "Liga o OpenProject, que fica desligado para poupar memória. Leva cerca de dois minutos; não espere nem repita, avise o usuário.", {},
      () => responder(async () => { await op.mudar("ligar"); aoLigar(); return "Ligando. Fica pronto em cerca de dois minutos."; })),
  ];
};

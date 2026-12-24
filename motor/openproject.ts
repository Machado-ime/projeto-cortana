// O OPENPROJECT é outro programa, neste computador: a Cortana só o liga, desliga
// e fala com ele pela API. Ler é livre; o que grava espera o "Aprovar" da tela.
// Antes de pedir a aprovação, o próprio OpenProject confere a mudança (os "form"
// da API), e a tela mostra o antes e o depois. Nada aqui apaga.
// Por que não o MCP dele: são 25 ferramentas, que pesariam em toda mensagem, e a
// tela mostraria códigos internos em vez de nomes. A API faz o mesmo e mais.
// O código dele não entra neste projeto. Instalar: ver LEIA-ME.md.

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { Passo } from "../frontend/src/motor/tarefas.ts";
import type { Aprovacoes, Mudanca } from "./aprovacoes.ts";
import { limpar, prazoPorExtenso, type Responder } from "./ferramentas.ts";

export type Situacao = "ausente" | "desligado" | "ligando" | "ligado";

export const ATIVIDADES_DO_OPENPROJECT: Record<string, string> = {
  listar_projetos: "Lendo o OpenProject", listar_tarefas_do_projeto: "Lendo o OpenProject",
  ver_tarefa_do_projeto: "Lendo o OpenProject", criar_tarefas_no_projeto: "Preparando as tarefas do projeto", mudar_tarefas_do_projeto: "Preparando a mudança no projeto",
  relacionar_tarefas_do_projeto: "Preparando a relação entre tarefas", comentar_tarefa_do_projeto: "Preparando o comentário",
  registrar_horas_no_projeto: "Preparando o registro de horas", criar_projeto: "Preparando o projeto", ligar_openproject: "Ligando o OpenProject",
};

const executar = (programa: string, ...argumentos: string[]) => new Promise<{ certo: boolean; texto: string }>((ok) => {
  execFile(programa, argumentos, { timeout: 90_000, maxBuffer: 50_000_000 }, (erro, saida, falha) => ok({ certo: !erro, texto: (saida || falha).trim() }));
});
const systemctl = (...argumentos: string[]) => executar("systemctl", "--user", ...argumentos);

// Ligado, ele ocupa perto de 2 GB: depois de uma hora sem uso, o motor desliga. Uso é o que o
// registro dele mostra além do que acontece sozinho: a conferência e a cópia dos projetos, feitas
// daqui, e as novidades que uma aba aberta e esquecida procura.
const SEM_USO = 60 * 60_000;
const ultimaHora = async () => (await executar("journalctl", "--user", "-q", "-o", "cat", "-S", "-60min", "-u", "openproject")).texto;
const SOZINHO = / method=GET path=(\/health_checks\/\S+|\/api\/v3\/(notifications|queries|work_packages)|\S+\/(update_streams|check_for_updates)) /;

type Item = Record<string, any>;
/** Com o dia da semana: sem ele, o Claude fazia a conta de cabeça e errava. */
const data = (iso: string | null) => (iso ? prazoPorExtenso(iso.split("-").reverse().join("/")) : "");
/** Uma linha da lista, para o Claude e para o plano do dia. */
export const linhaDoPasso = (p: Passo, comProjeto = true) =>
  `#${p.numero} ${p.titulo} (${[p.tipo, p.estado, p.prazo ? `prazo ${data(p.prazo)}` : "sem prazo", p.com && `com ${p.com}`, comProjeto && `projeto ${p.projeto}`].filter(Boolean).join(", ")})`;
const simples = (t: string) => limpar(t).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const horas = (iso: string | null) => {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?.*)?$/.exec(iso ?? "");
  return m ? `${Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)}h${(m[3] ?? "0").padStart(2, "0")}` : "0h00";
};
export const RELACOES = { depois_de: ["follows", "só começa depois de"], antes_de: ["precedes", "termina antes de começar"], bloqueia: ["blocks", "bloqueia"],
  exige: ["requires", "exige"], duplica: ["duplicates", "duplica"], relacionada: ["relates", "tem relação com"] } as const;
type Campos = { titulo?: string; descricao?: string; tipo?: string; estado?: string; prioridade?: string; inicio?: string; prazo?: string; progresso?: number; pai?: number };
const paraIso = (d: string) => { prazoPorExtenso(d); return d.split("/").reverse().join("-"); };

/** Confere uma por uma antes de pedir o sim. Com várias, o erro diz de qual é. */
async function preparar<T>(lista: T[], nome: (item: T) => string, montar: (item: T) => Promise<Mudanca | undefined>): Promise<Mudanca[]> {
  const prontas: Mudanca[] = [];
  for (const item of lista) {
    const pronta = await montar(item).catch((e: Error) => { throw new Error(lista.length > 1 ? `${nome(item)}: ${e.message} Corrija e mande todas de novo.` : e.message); });
    if (pronta) prontas.push(pronta);
  }
  return prontas;
}

export class OpenProject {
  private endereco: string;
  private arquivo: string;
  private controlar: typeof systemctl;
  private registro: typeof ultimaHora;
  private uso = 0;
  /** A última vez que a Cortana gravou algo nele. */
  mudouEm = 0;

  constructor({ endereco = "http://localhost:5200", arquivo = `${homedir()}/openproject/token`, controlar = systemctl, registro = ultimaHora } = {}) {
    this.endereco = endereco;
    this.arquivo = arquivo;
    this.controlar = controlar;
    this.registro = registro;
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

  /** Uma hora ligado, com o computador acordado, e ninguém usou? Na dúvida, não. */
  async parado(agora = Date.now()): Promise<boolean> {
    if (agora - this.uso < SEM_USO) return false;
    const linhas = (await this.registro()).split("\n"), pedidos = linhas.filter((l) => l.includes(" method="));
    if (linhas.some((l) => l.startsWith("Started openproject.service"))) return false; // ligado há menos de uma hora
    // A conferência é a cada 30 s. Menos de 100 em uma hora: o computador dormiu, ou o registro não serve.
    return pedidos.filter((l) => l.includes(" path=/health_checks/")).length >= 100 && pedidos.every((l) => SOZINHO.test(l));
  }

  private async pedir(caminho: string, corpo?: object, metodo = corpo ? "POST" : "GET"): Promise<Item> {
    const s = await this.situacao();
    if (s === "ausente") throw new Error("O OpenProject não está instalado neste computador.");
    if (s !== "ligado") throw new Error(s === "ligando" ? "O OpenProject ainda está ligando. Leva cerca de dois minutos." : "O OpenProject está desligado. Dá para ligar em Projetos, no HUD, ou com ligar_openproject.");
    const r = await fetch(`${this.endereco}/api/v3/${caminho}`, {
      method: metodo, redirect: "error", signal: AbortSignal.timeout(30_000), body: corpo && JSON.stringify(corpo),
      headers: { authorization: `Basic ${Buffer.from(`apikey:${this.chave()}`).toString("base64")}`, ...(corpo && { "content-type": "application/json" }) },
    });
    const d = await r.json().catch(() => ({})) as Item;
    if (r.status === 409) throw new Error("A tarefa mudou no OpenProject enquanto o pedido esperava. NADA FOI ALTERADO; leia de novo e refaça.");
    if (!r.ok) throw new Error(`O OpenProject recusou: ${limpar(String(d.message ?? `erro ${r.status}`))}`);
    if (metodo !== "GET" && !caminho.endsWith("/form")) this.mudouEm = Date.now();
    return d;
  }

  async projetos(): Promise<string> {
    const d = await this.pedir("projects?pageSize=200");
    return d._embedded.elements.filter((p: Item) => p.active).map((p: Item) => `[${p.id}] ${limpar(p.name)}`).join("\n") || "Nenhum projeto.";
  }

  private async lista({ projeto, busca, concluidas }: { projeto?: number; busca?: string; concluidas?: boolean } = {}): Promise<{ passos: Passo[]; total: number }> {
    const filtros = [...(concluidas ? [] : [{ status: { operator: "o", values: null } }]), ...(busca ? [{ subjectOrId: { operator: "**", values: [limpar(busca)] } }] : [])];
    const consulta = new URLSearchParams({ pageSize: "100", sortBy: '[["dueDate","asc"]]', filters: JSON.stringify(filtros) });
    const d = await this.pedir(`${projeto ? `projects/${projeto}/` : ""}work_packages?${consulta}`);
    const itens = d._embedded.elements as Item[];
    const nome = (link?: Item) => limpar(String(link?.title ?? ""));
    const maiores = new Set(itens.map((t) => Number(String(t._links.parent?.href ?? "").split("/").pop())));
    const passos = itens.map(({ _links: l, ...t }): Passo => ({
      numero: t.id, titulo: limpar(t.subject), projeto: nome(l.project), tipo: nome(l.type), estado: nome(l.status), inicio: t.startDate ?? null, prazo: t.dueDate ?? t.date ?? null,
      progresso: t.percentageDone ?? 0, ...(l.assignee?.title && { com: nome(l.assignee) }), ...((l.children?.length || maiores.has(t.id)) && { contem: true as const }),
    }));
    return { passos, total: d.total };
  }

  async tarefas(filtro: { projeto?: number; busca?: string; concluidas?: boolean } = {}): Promise<string> {
    this.uso = Date.now(); // no registro, é igual à cópia dos projetos
    const { passos, total } = await this.lista(filtro);
    const linhas = passos.map((p) => linhaDoPasso(p, !filtro.projeto));
    if (total > linhas.length) linhas.push(`Mostrando ${linhas.length} de ${total}. O resto está em ${this.endereco}.`);
    return linhas.join("\n") || (filtro.concluidas ? "Nenhuma tarefa." : "Nenhuma tarefa aberta.");
  }

  /** As abertas de todos os projetos, para guardar e mostrar com ele desligado. */
  async abertas(): Promise<Passo[]> { return (await this.lista()).passos; }

  async ver(numero: number): Promise<string> {
    const filtro = encodeURIComponent(JSON.stringify([{ involved: { operator: "=", values: [String(numero)] } }]));
    const t = await this.pedir(`work_packages/${numero}`);
    const relacoes = (await this.pedir(`relations?filters=${filtro}&pageSize=100`))._embedded.elements as Item[];
    const comentarios = ((await this.pedir(`work_packages/${numero}/activities`))._embedded.elements as Item[]).filter((a) => a.comment?.raw).slice(-5);
    const l = t._links;
    const id = (link: Item) => String(link?.href ?? "").split("/").pop();
    return [
      `#${t.id} ${limpar(t.subject)}`,
      `Projeto: ${l.project?.title} | Tipo: ${l.type?.title} | Estado: ${l.status?.title} | Prioridade: ${l.priority?.title}`,
      `Início: ${data(t.startDate ?? t.date) || "sem data"} | Prazo: ${data(t.dueDate ?? t.date) || "sem prazo"} | Progresso: ${t.percentageDone ?? 0}% | Horas registradas: ${horas(t.spentTime)}`,
      ...(l.parent?.href ? [`Faz parte de: #${id(l.parent)} ${l.parent.title}`] : []),
      ...(l.children ?? []).map((f: Item) => `Contém: #${id(f)} ${f.title}`),
      ...(t.description?.raw ? [`Descrição: ${t.description.raw}`] : []),
      ...relacoes.map((r) => {
        const frase = Object.values(RELACOES).find(([tipo]) => tipo === r.type)?.[1] ?? r.type;
        return `Relação: #${id(r._links.from)} ${r._links.from.title} | ${frase} | #${id(r._links.to)} ${r._links.to.title}`;
      }),
      ...comentarios.map((c) => `Comentário (${new Date(c.createdAt).toLocaleDateString("pt-BR")}): ${c.comment.raw}`),
    ].map(limpar).join("\n");
  }

  /** Um "form" da API confere sem gravar. Os erros vêm antes de incomodar o usuário. */
  private async conferir(caminho: string, corpo: object): Promise<Item> {
    const d = (await this.pedir(caminho, corpo))._embedded as Item;
    const erros = Object.values(d.validationErrors as Record<string, Item>).map((e) => limpar(e.message));
    if (erros.length) throw new Error(`O OpenProject não aceita: ${erros.join(" ")} NADA FOI ALTERADO.`);
    return d;
  }

  /** Troca nomes por códigos, só entre os valores que o OpenProject permite neste caso. */
  private escolher(form: Item, campo: string, nome: string): Item {
    const opcoes = (form.schema[campo]?._embedded?.allowedValues ?? []) as Item[];
    const achada = opcoes.find((o) => simples(o.name) === simples(nome));
    if (!achada) throw new Error(`"${limpar(nome)}" não serve aqui. Opções: ${opcoes.map((o) => limpar(o.name)).join(", ") || "nenhuma"}.`);
    return { href: achada._links.self.href };
  }

  private async montar(form: string, base: object, c: Campos, lido?: Item): Promise<{ corpo: Item; antes: Item; depois: Item }> {
    const vazio = lido ?? await this.conferir(form, { subject: "-", ...base });
    const tipo = c.tipo && this.escolher(vazio, "type", c.tipo);
    // Marco tem um dia só ("date"), e as opções mudam com o tipo.
    const comTipo = tipo ? await this.conferir(form, { subject: "-", ...base, _links: { type: tipo } }) : vazio;
    const marco = "date" in comTipo.payload;
    if (marco && c.inicio && c.prazo && c.inicio !== c.prazo) throw new Error("Um marco tem um dia só: use apenas o prazo.");
    if (!marco && c.inicio && c.prazo && paraIso(c.inicio) > paraIso(c.prazo)) throw new Error("O início não pode ser depois do prazo.");
    const titulo = c.titulo === undefined ? undefined : limpar(c.titulo);
    if (titulo === "") throw new Error("A tarefa precisa de um título.");
    const dia = c.prazo ?? c.inicio;
    const corpo: Item = {
      ...base, ...(titulo && { subject: titulo }), ...(c.descricao !== undefined && { description: { raw: limpar(c.descricao) } }),
      ...(marco ? dia && { date: paraIso(dia) } : { ...(c.inicio && { startDate: paraIso(c.inicio) }), ...(c.prazo && { dueDate: paraIso(c.prazo) }) }),
      ...(c.progresso !== undefined && { percentageDone: c.progresso }),
      _links: {
        ...(tipo && { type: tipo }), ...(c.estado && { status: this.escolher(comTipo, "status", c.estado) }),
        ...(c.prioridade && { priority: this.escolher(comTipo, "priority", c.prioridade) }), ...(c.pai && { parent: { href: `/api/v3/work_packages/${c.pai}` } }),
      },
    };
    return { corpo, antes: vazio.payload, depois: (await this.conferir(form, corpo)).payload };
  }

  private descrever(p: Item): Record<string, string> {
    const l = p._links;
    return Object.fromEntries(Object.entries({
      Título: p.subject, Tipo: l.type?.title, Estado: l.status?.title, Prioridade: l.priority?.title, "Faz parte de": l.parent?.title,
      Início: data(p.startDate), Prazo: data(p.dueDate ?? p.date), Progresso: p.percentageDone == null ? "" : `${p.percentageDone}%`, Descrição: p.description?.raw,
    }).map(([k, v]) => [k, limpar(String(v ?? ""))]));
  }

  private async gravar(aprovacoes: Aprovacoes, titulo: string, linhas: string[], fazer: () => Promise<string>): Promise<string> {
    return (await aprovacoes.fazer(titulo, [{ texto: linhas.join("\n"), fazer }])).texto;
  }

  private async nome(numero: number): Promise<string> {
    const t = await this.pedir(`work_packages/${numero}`);
    return `#${t.id} ${limpar(t.subject)}`;
  }

  async criar(aprovacoes: Aprovacoes, { projeto, tarefas }: { projeto: number; tarefas: (Campos & { titulo: string })[] }): Promise<string> {
    const nome = limpar((await this.pedir(`projects/${projeto}`)).name), form = `projects/${projeto}/work_packages/form`, varias = tarefas.length > 1;
    const vazio = await this.conferir(form, { subject: "-" });
    const itens = await preparar(tarefas, (t) => t.titulo, async (t) => {
      const { corpo, depois } = await this.montar(form, {}, t, vazio);
      const { Título, Prazo, ...resto } = this.descrever(depois);
      const linhas = [`Prazo: ${Prazo || "sem prazo"}`, ...Object.entries(resto).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`)];
      return {
        texto: varias ? `${Título}\n${linhas.join(" · ")}` : [Título, `Projeto: ${nome}`, ...linhas].join("\n"),
        fazer: async () => {
          const nova = await this.pedir(`projects/${projeto}/work_packages`, corpo);
          return `Criada no OpenProject: #${nova.id} ${limpar(nova.subject)}, em "${nome}". Link: ${this.endereco}/work_packages/${nova.id}`;
        },
      };
    });
    return (await aprovacoes.fazer(varias ? `Criar ${tarefas.length} tarefas no projeto ${nome}` : "Criar tarefa no OpenProject", itens)).texto;
  }

  async mudarTarefas(aprovacoes: Aprovacoes, mudancas: (Campos & { numero: number })[]): Promise<string> {
    const iguais: string[] = [];
    const itens = await preparar(mudancas, (m) => `#${m.numero}`, async ({ numero, ...campos }) => {
      const t = await this.pedir(`work_packages/${numero}`), nome = `#${numero} ${limpar(t.subject)}`;
      // Com a versão lida agora, uma mudança feita por fora durante a espera é recusada (409).
      const { corpo, antes, depois } = await this.montar(`work_packages/${numero}/form`, { subject: t.subject, lockVersion: t.lockVersion }, campos);
      const a = this.descrever(antes), d = this.descrever(depois);
      const linhas = Object.keys(d).filter((k) => a[k] !== d[k]).map((k) => `${k}: ${a[k] || "vazio"} → ${d[k] || "vazio"}`);
      if (!linhas.length) return void iguais.push(nome);
      return { texto: [nome, ...linhas].join("\n"), fazer: async () => {
        await this.pedir(`work_packages/${numero}`, corpo, "PATCH");
        return `Mudada no OpenProject: ${nome}. ${linhas.join("; ")}`;
      } };
    });
    const iguaisJa = iguais.length ? [`Nada a mudar, já está assim: ${iguais.join("; ")}.`] : [];
    if (!itens.length) return iguaisJa[0];
    return [(await aprovacoes.fazer(`Mudar ${itens.length > 1 ? `${itens.length} tarefas` : "tarefa"} no OpenProject`, itens)).texto, ...iguaisJa].join("\n");
  }

  async relacionar(aprovacoes: Aprovacoes, relacoes: { numero: number; relacao: keyof typeof RELACOES; outra: number }[]): Promise<string> {
    const itens = await preparar(relacoes, (e) => `#${e.numero} e #${e.outra}`, async (e) => {
      const [tipo, frase] = RELACOES[e.relacao], mexe = tipo === "follows" || tipo === "precedes";
      return {
        texto: [`${await this.nome(e.numero)} ${frase} ${await this.nome(e.outra)}`, ...(mexe ? ["O OpenProject pode mover as datas por causa disso."] : [])].join("\n"),
        fazer: async () => {
          await this.pedir(`work_packages/${e.numero}/relations`, { type: tipo, _links: { to: { href: `/api/v3/work_packages/${e.outra}` } } });
          const datas = mexe ? await Promise.all([e.numero, e.outra].map(async (n) => {
            const t = await this.pedir(`work_packages/${n}`);
            return `#${n} agora: ${data(t.startDate ?? t.date) || "sem início"} a ${data(t.dueDate ?? t.date) || "sem prazo"}`;
          })) : [];
          return [`Relação criada: #${e.numero} ${frase} #${e.outra}.`, ...datas].join("\n");
        },
      };
    });
    return (await aprovacoes.fazer(itens.length > 1 ? `Criar ${itens.length} relações no OpenProject` : "Relacionar tarefas no OpenProject", itens)).texto;
  }

  async comentar(aprovacoes: Aprovacoes, e: { numero: number; texto: string }): Promise<string> {
    const texto = limpar(e.texto);
    if (!texto) throw new Error("O comentário está vazio.");
    return this.gravar(aprovacoes, "Comentar no OpenProject", [await this.nome(e.numero), `Comentário: ${texto}`], async () => {
      await this.pedir(`work_packages/${e.numero}/activities`, { comment: { raw: texto } });
      return `Comentário gravado em #${e.numero}.`;
    });
  }

  async registrarHoras(aprovacoes: Aprovacoes, e: { numero: number; minutos: number; dia: string; atividade?: string; comentario?: string }): Promise<string> {
    const comentario = limpar(e.comentario ?? "");
    const base = { hours: `PT${Math.floor(e.minutos / 60)}H${e.minutos % 60}M`, spentOn: paraIso(e.dia), ...(comentario && { comment: { raw: comentario } }) };
    const entity = { href: `/api/v3/work_packages/${e.numero}` };
    const form = await this.conferir("time_entries/form", { ...base, _links: { entity } });
    const corpo = { ...base, _links: { entity, ...(e.atividade && { activity: this.escolher(form, "activity", e.atividade) }) } };
    await this.conferir("time_entries/form", corpo);
    const linhas = [await this.nome(e.numero), `Tempo: ${horas(base.hours)}`, `Dia: ${prazoPorExtenso(e.dia)}`, ...(e.atividade ? [`Atividade: ${limpar(e.atividade)}`] : []), ...(comentario ? [`Comentário: ${comentario}`] : [])];
    return this.gravar(aprovacoes, "Registrar horas no OpenProject", linhas, async () => {
      await this.pedir("time_entries", corpo);
      return `Registrado: ${horas(base.hours)} em #${e.numero}.`;
    });
  }

  async criarProjeto(aprovacoes: Aprovacoes, e: { nome: string; descricao?: string }): Promise<string> {
    const nome = limpar(e.nome), descricao = limpar(e.descricao ?? "");
    const corpo = { name: nome, ...(descricao && { description: { raw: descricao } }) };
    await this.conferir("projects/form", corpo);
    return this.gravar(aprovacoes, "Criar projeto no OpenProject", [nome, ...(descricao ? [`Descrição: ${descricao}`] : [])], async () => {
      const p = await this.pedir("projects", corpo);
      return `Projeto criado: [${p.id}] ${limpar(p.name)}. Link: ${this.endereco}/projects/${p.identifier}`;
    });
  }
}

export type Copia = { em: number; tarefas: Passo[] };

/** Com ele desligado, a última cópia responde na hora, dizendo de quando é. */
async function daCopia(op: OpenProject, copia?: Copia, busca = ""): Promise<string | undefined> {
  const situacao = copia && await op.situacao();
  if (!situacao || situacao === "ligado" || situacao === "ausente") return undefined;
  const passos = copia.tarefas.filter((p) => simples(`${p.titulo} ${p.projeto}`).includes(simples(busca)));
  const lida = new Date(copia.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  return [`O OpenProject está ${situacao}. Esta é a cópia das tarefas abertas de todos os projetos, lida em ${lida}; para ver o resto ou mudar algo, ele precisa estar ligado.`,
    ...(passos.length ? passos.map((p) => linhaDoPasso(p)) : ["Nenhuma tarefa aberta com esse texto na cópia."])].join("\n");
}

export const ferramentasDoOpenProject = (op: OpenProject, aprovacoes: Aprovacoes, aoLigar: () => void, copia: () => Copia | undefined = () => undefined) => (responder: Responder) => {
  const leitura = { annotations: { readOnlyHint: true } };
  const dia = z.string().optional().describe("dd/mm/aaaa. Omitir se o usuário não disse.");
  const numero = z.number().int().positive();
  const campos = { descricao: z.string().max(2000).optional(), tipo: z.string().optional().describe("Ex.: Tarefa, Marco."), prioridade: z.string().optional(),
    inicio: dia, prazo: dia, pai: numero.optional().describe("Número da tarefa maior de que esta faz parte.") };
  return [
    tool("listar_projetos", "Projetos do OpenProject, com o número de cada um.", {}, () => responder(async () => await daCopia(op, copia()) ?? op.projetos()), leitura),
    tool("listar_tarefas_do_projeto", "Tarefas do OpenProject, por prazo: as abertas, ou todas com `concluidas`. Sem `projeto`, de todos. `busca` procura no título.",
      { projeto: numero.optional(), busca: z.string().max(100).optional(), concluidas: z.boolean().optional() }, (e) => responder(async () => await daCopia(op, copia(), e.busca) ?? op.tarefas(e)), leitura),
    tool("ver_tarefa_do_projeto", "Uma tarefa do OpenProject por inteiro: descrição, datas, progresso, horas, relações e últimos comentários.", { numero }, (e) => responder(() => op.ver(e.numero)), leitura),
    tool("criar_tarefas_no_projeto", "Cria tarefas, marcos ou outros tipos em um projeto do OpenProject, todas em uma chamada. O usuário aprova na tela.",
      { projeto: numero.describe("Número visto em listar_projetos."), tarefas: z.array(z.object({ titulo: z.string().min(1).max(255), ...campos })).min(1).max(20) }, (e) => responder(() => op.criar(aprovacoes, e))),
    tool("mudar_tarefas_do_projeto", "Muda tarefas do OpenProject, inclusive concluir (pelo estado), todas em uma chamada. Envie só o que muda; `descricao` substitui a atual. A tela mostra o antes e o depois, e o usuário aprova.",
      { mudancas: z.array(z.object({ numero, titulo: z.string().min(1).max(255).optional(), estado: z.string().optional().describe("Nome do estado. Se não servir, a resposta traz as opções."),
        progresso: z.number().int().min(0).max(100).optional(), ...campos })).min(1).max(20) }, (e) => responder(() => op.mudarTarefas(aprovacoes, e.mudancas))),
    tool("relacionar_tarefas_do_projeto", "Cria dependências ou relações, todas em uma chamada: `numero` [relacao] `outra`. O usuário aprova na tela.",
      { relacoes: z.array(z.object({ numero, relacao: z.enum(Object.keys(RELACOES) as [keyof typeof RELACOES]), outra: numero })).min(1).max(20) }, (e) => responder(() => op.relacionar(aprovacoes, e.relacoes))),
    tool("comentar_tarefa_do_projeto", "Escreve um comentário em uma tarefa do OpenProject. O usuário aprova na tela.",
      { numero, texto: z.string().min(1).max(2000) }, (e) => responder(() => op.comentar(aprovacoes, e))),
    tool("registrar_horas_no_projeto", "Registra tempo trabalhado em uma tarefa do OpenProject. O usuário aprova na tela.",
      { numero, minutos: z.number().int().min(1).max(1440), dia: z.string().describe("dd/mm/aaaa"), atividade: z.string().optional().describe("Só se o usuário disser."), comentario: z.string().max(500).optional() },
      (e) => responder(() => op.registrarHoras(aprovacoes, e))),
    tool("criar_projeto", "Cria um projeto no OpenProject. O usuário aprova na tela.",
      { nome: z.string().min(1).max(255), descricao: z.string().max(2000).optional() }, (e) => responder(() => op.criarProjeto(aprovacoes, e))),
    tool("ligar_openproject", "Liga o OpenProject, que fica desligado para poupar memória e desliga sozinho depois de 1 hora sem uso. Leva cerca de dois minutos; não espere nem repita, avise o usuário.", {},
      () => responder(async () => { await op.mudar("ligar"); aoLigar(); return "Ligando. Fica pronto em cerca de dois minutos."; })),
  ];
};

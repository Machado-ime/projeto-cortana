// O PAINEL TAREFAS: a lista, a agenda dos próximos 7 dias, as refeições e os próximos
// passos dos projetos em uma leitura só. Não usa IA. O que não puder ser lido vem dizendo
// que não foi lido, para uma falha nunca parecer um dia livre ou uma lista vazia.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { z } from "zod";
import type { DiaNaTela, Refeicoes, Tarefa } from "../frontend/src/motor/tarefas.ts";
import type { Dia } from "./dia.ts";
import { hora } from "./encaixe.ts";
import { limpar, rodar as rodarScript, TAREFAS } from "./ferramentas.ts";
import type { Roteiros } from "./roteiro.ts";

const DIAS = 7;
const chave = (d: Date) => d.toLocaleDateString("en-CA"); // 2026-12-24

export async function lerODia({ dia, roteiros, refeicoes, rodar = rodarScript }: { dia: Dia; roteiros: Pick<Roteiros, "projetos">; refeicoes?: (dias: string[]) => Promise<Refeicoes>; rodar?: typeof rodarScript }, agora = new Date()): Promise<DiaNaTela> {
  const dias = Array.from({ length: DIAS }, (_, n) => chave(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + n)));
  const [tarefas, comida] = await Promise.all([
    rodar(TAREFAS, ["json"]).then((texto) => JSON.parse(texto) as Tarefa[]).catch((e: Error) => ({ falha: limpar(e.message) })),
    refeicoes?.(dias), dia.conferir(agora),
  ]);
  const compromissos = (dia.eventos(agora) ?? []).filter((e) => dias.includes(chave(e.de))).map((e) => ({
    dia: chave(e.de), de: hora(e.de.getTime()), ate: chave(e.ate) > chave(e.de) ? "24:00" : hora(e.ate.getTime()), titulo: e.titulo,
    ...(e.diaTodo && { diaTodo: true as const }), ...(e.livre && { livre: true as const }),
  }));
  return { hoje: dias[0], agenda: { ...dia.leitura(agora), compromissos }, tarefas, projetos: roteiros.projetos(), refeicoes: comida };
}

/** O que foi comido hoje e o que está planejado, pela API da Nutrição, com a chave da Cortana. Só lê. */
export async function lerRefeicoes(dias: string[]): Promise<Refeicoes> {
  const ler = async (rota: string) => {
    const chaveDela = await readFile(`${process.env.MEAL_PLANNER_SEGREDOS || `${homedir()}/.config/cortana/meal-planner`}/cortana.token`, "utf-8");
    const r = await fetch(`http://127.0.0.1:${process.env.MEAL_PLANNER_PORTA || 5180}/api/${rota}`, { headers: { authorization: `Bearer ${chaveDela.trim()}` }, redirect: "error", signal: AbortSignal.timeout(4_000) });
    if (r.status === 404) return { refeicoes: [] }; // semana sem planejamento
    if (!r.ok) throw new Error(`erro ${r.status}`);
    return r.json() as Promise<any>;
  };
  try {
    // Os 7 dias podem cair em duas semanas do planejamento.
    const [d, ...semanas] = await Promise.all([ler(`registro?data=${dias[0]}`), ler(`plano?semana=${dias[0]}`), ler(`plano?semana=${dias.at(-1)}`)]);
    const planejadas = new Map(semanas.flatMap((s) => s.refeicoes).filter((m) => dias.includes(m.data)).map((m) => [m.id, { dia: m.data, nome: m.tipo, prato: limpar(m.nome) }]));
    return {
      agora: d.agora, hoje: d.refeicoes.map((r: any) => ({ nome: r.refeicao, itens: r.itens.map((i: any) => limpar(i.nome)) })), planejadas: [...planejadas.values()],
      ...(d.itens && { total: { kcal: d.total.kcal, proteina: d.total.proteina, faltam: !!(d.total.faltam.kcal || d.total.faltam.proteina) } }),
      metas: d.metas.map((m: any) => ({ nutriente: m.nutriente, texto: m.texto, situacao: m.situacao })),
    };
  } catch (erro) {
    console.warn(`Refeições: ${(erro as Error).message}`);
    return { falha: "A Nutrição está desligada ou não respondeu." };
  }
}

// ---------- os cliques ----------

const DESCRICAO = z.string().max(300).transform(limpar).pipe(z.string().min(1));
const PRAZO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(), LEMBRETE = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullish();
const REPETE = z.string().max(60).transform(limpar).optional(), NUMERO = z.number().int().positive();
const PEDIDO = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("adicionar"), descricao: DESCRICAO, prazo: PRAZO, lembrete: LEMBRETE, repete: REPETE }),
  z.object({ acao: z.literal("editar"), numero: NUMERO, descricao: DESCRICAO.optional(), prazo: PRAZO, lembrete: LEMBRETE, repete: REPETE }),
  z.object({ acao: z.enum(["concluir", "reabrir", "apagar"]), numero: NUMERO }),
]);

/** Muda a lista. Nulo tira o prazo ou o lembrete; o que não veio fica como está. */
export async function mudarTarefa(pedido: unknown, roteiros: Pick<Roteiros, "acompanhar">, rodar = rodarScript): Promise<void> {
  const lido = PEDIDO.safeParse(pedido);
  if (!lido.success) throw new Error("Confira a tarefa: algum campo não foi entendido.");
  const d = lido.data;
  if (d.acao === "adicionar" || d.acao === "editar") {
    const escrito = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/") + iso.slice(10).replace("T", " "); // 24/12/2026 14:30
    const opcoes = [
      ...(["prazo", "lembrete"] as const).flatMap((c) => d[c] ? [`--${c}=${escrito(d[c])}`] : d[c] === null && d.acao === "editar" ? [`--sem-${c}`] : []),
      ...(d.repete ? [`--repete=${d.repete}`] : []),
    ];
    if (d.acao === "adicionar") return void await rodar(TAREFAS, ["adicionar", ...opcoes, "--", d.descricao]);
    await rodar(TAREFAS, ["editar", String(d.numero), ...(d.descricao ? [`--descricao=${d.descricao}`] : []), ...opcoes]);
    return roteiros.acompanhar(d.numero, { titulo: d.descricao });
  }
  await rodar(TAREFAS, [d.acao, String(d.numero)]);
  roteiros.acompanhar(d.numero, d.acao === "apagar" ? { apagada: true } : { feito: d.acao === "concluir" });
}

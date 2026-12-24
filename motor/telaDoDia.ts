// O PAINEL TAREFAS: a lista, os vencimentos, a agenda dos próximos 7 dias, as refeições e os
// próximos passos dos projetos em uma leitura só. Não usa IA. O que não puder ser lido vem dizendo
// que não foi lido, para uma falha nunca parecer um dia livre ou uma lista vazia.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import type { DiaNaTela, Refeicoes, Tarefa, Vencimento } from "../frontend/src/motor/tarefas.ts";
import type { Dia } from "./dia.ts";
import { hora } from "./encaixe.ts";
import { limpar, rodar as rodarScript, TAREFAS } from "./ferramentas.ts";
import { VENCIMENTOS } from "./lembretes.ts";
import type { Roteiros } from "./roteiro.ts";

const DIAS = 7;
const chave = (d: Date) => d.toLocaleDateString("en-CA"); // 2026-12-24

export async function lerODia({ dia, roteiros, refeicoes, rodar = rodarScript }: { dia: Dia; roteiros: Pick<Roteiros, "projetos">; refeicoes?: (dias: string[]) => Promise<Refeicoes>; rodar?: typeof rodarScript }, agora = new Date()): Promise<DiaNaTela> {
  const dias = Array.from({ length: DIAS }, (_, n) => chave(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + n)));
  const lista = <T>(script: string, ...argumentos: string[]) => rodar(script, argumentos).then((texto) => JSON.parse(texto) as T[]).catch((e: Error) => ({ falha: limpar(e.message) }));
  const [tarefas, vencimentos, comida] = await Promise.all([lista<Tarefa>(TAREFAS, "json"), lista<Vencimento>(VENCIMENTOS, "json", "--dias", String(DIAS - 1)), refeicoes?.(dias), dia.conferir(agora)]);
  const compromissos = (dia.eventos(agora) ?? []).filter((e) => dias.includes(chave(e.de))).map((e) => ({
    dia: chave(e.de), de: hora(e.de.getTime()), ate: chave(e.ate) > chave(e.de) ? "24:00" : hora(e.ate.getTime()), titulo: e.titulo,
    ...(e.diaTodo && { diaTodo: true as const }), ...(e.livre && { livre: true as const }),
  }));
  return { hoje: dias[0], agenda: { ...dia.leitura(agora), compromissos }, tarefas, vencimentos, projetos: roteiros.projetos(), refeicoes: comida };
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

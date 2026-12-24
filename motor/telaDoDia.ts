// O PAINEL TAREFAS: a lista, os vencimentos, a agenda dos próximos 7 dias, as refeições e os
// próximos passos dos projetos em uma leitura só, para a tela ou em texto. Não usa IA. O que não
// puder ser lido vem dizendo que não foi lido, para uma falha nunca parecer um dia livre.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { maisDias, maiuscula, minutos, minutosDe, montarDia, nomeDoDia, porExtenso, quandoVence, REFEICOES, type DiaNaTela, type Momento, type Refeicoes, type Roteiro, type Tarefa, type Vencimento } from "../frontend/src/motor/tarefas.ts";
import type { Dia } from "./dia.ts";
import { hora } from "./encaixe.ts";
import { limpar, rodar as rodarScript, TAREFAS } from "./ferramentas.ts";
import { VENCIMENTOS } from "./lembretes.ts";
import type { Roteiros } from "./roteiro.ts";

const DIAS = 7;
const chave = (d: Date) => d.toLocaleDateString("en-CA"); // 2026-12-24

/** `perguntada`: ele quer o dia de agora, então a agenda é lida de novo na hora. */
export async function lerODia({ dia, roteiros, refeicoes, perguntada, rodar = rodarScript }: { dia: Dia; roteiros: Pick<Roteiros, "projetos">; refeicoes?: (dias: string[]) => Promise<Refeicoes>; perguntada?: boolean; rodar?: typeof rodarScript }, agora = new Date()): Promise<DiaNaTela> {
  const dias = Array.from({ length: DIAS }, (_, n) => chave(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + n)));
  const lista = <T>(script: string, ...argumentos: string[]) => rodar(script, argumentos).then((texto) => JSON.parse(texto) as T[]).catch((e: Error) => ({ falha: limpar(e.message) }));
  const [tarefas, vencimentos, comida] = await Promise.all([lista<Tarefa>(TAREFAS, "json"), lista<Vencimento>(VENCIMENTOS, "json", "--dias", String(DIAS - 1)), refeicoes?.(dias), dia.conferir(agora, perguntada)]);
  const compromissos = (dia.eventos(agora) ?? []).filter((e) => dias.includes(chave(e.de))).map((e) => ({
    dia: chave(e.de), de: hora(e.de.getTime()), ate: chave(e.ate) > chave(e.de) ? "24:00" : hora(e.ate.getTime()), titulo: e.titulo,
    ...(e.diaTodo && { diaTodo: true as const }), ...(e.livre && { livre: true as const }),
  }));
  return { hoje: dias[0], agenda: { ...dia.leitura(agora), compromissos }, tarefas, vencimentos, projetos: roteiros.projetos(), refeicoes: comida };
}

/** O mesmo dia do painel, em texto e só com o que falta: responde "o que eu tenho que fazer hoje?" sem o Claude. */
export function diaEmTexto(dados: DiaNaTela, roteiros: Roteiro[], quando: "hoje" | "amanha", agora = new Date()): string {
  const { hoje, agenda, tarefas, vencimentos, refeicoes } = dados, dia = quando === "hoje" ? hoje : maisDias(hoje, 1), nome = nomeDoDia(dia, hoje);
  const { roteiro, linha, diaTodo, vencem, lista, repetem, outras, feitas, total } = montarDia(dados, roteiros, dia), proposta = roteiro?.estado === "proposta";
  const falhas = Object.entries({ "": agenda, "A lista de tarefas não foi lida: ": tarefas, "Os vencimentos não foram lidos: ": vencimentos, "As refeições não foram lidas: ": refeicoes })
    .flatMap(([o, lido]) => lido && "falha" in lido && lido.falha ? [`${o}${lido.falha}`] : []); // a da agenda já vem dizendo o que é
  const acabou = (m: Momento) => dia === hoje && !!m.ate && minutos(m.ate) <= minutosDe(agora);
  const passos = (dados.projetos?.tarefas ?? []).filter((p) => !p.contem && p.prazo && p.prazo <= dia && (proposta || !roteiro?.blocos.some((b) => b.projeto === p.numero)));
  const comida = refeicoes && !("falha" in refeicoes) ? refeicoes : undefined, daqui = dia === hoje ? REFEICOES.findIndex(([r]) => r === comida?.agora) : 0;
  const pratos = REFEICOES.slice(Math.max(0, daqui)).filter(([r]) => dia !== hoje || !comida?.hoje.find((x) => x.nome === r)?.itens.length)
    .flatMap(([r]) => (comida?.planejadas ?? []).filter((x) => x.dia === dia && x.nome === r).map((x) => `${maiuscula(r)}: ${x.prato}`));
  const parte = (titulo: string, itens: string[]) => itens.length ? `**${titulo}**\n${itens.map((i) => `- ${i}`).join("\n")}` : "";
  const emLinha = (m: Momento) => `${m.de}${m.ate ? ` às ${m.ate}` : ""}: ${m.titulo}${m.lugar ? ` [${m.lugar}]` : ""}${m.conflito ? " (um compromisso entrou neste horário)" : ""}${m.passo ? `. Comece por: ${m.passo}` : ""}`;
  const falta = [
    diaTodo.length ? `O dia todo: ${diaTodo.join(", ")}.` : "",
    parte("Horários", linha.filter((m) => !m.feito && !(proposta && m.bloco) && !(m.tipo === "compromisso" && acabou(m))).map(emLinha)),
    parte(`Para ${nome}`, [...vencem.filter((v) => !v.resolvido).map((v) => `${v.nome} (${quandoVence(v, hoje)})`),
      ...lista.filter((t) => !t.feita).map((t) => `${t.descricao}${t.prazo && t.prazo < hoje ? ` (atrasada, era ${nomeDoDia(t.prazo, hoje)})` : ""}`)]),
    parte("Projetos", passos.map((p) => `${p.titulo} (${p.projeto}, ${p.prazo! < hoje ? "venceu" : "até"} ${nomeDoDia(p.prazo!, hoje)})`)),
    parte("Rotina", repetem.filter((t) => !t.feita).map((t) => t.descricao)),
    parte("Refeições", pratos),
  ].filter(Boolean);
  return [
    `${maiuscula(porExtenso(dia))}${total ? `: ${feitas} de ${total} feitas` : ""}.`, ...falhas, agenda.aviso,
    agenda.em && agora.getTime() - agenda.em > 60_000 && `A agenda é a das ${hora(agenda.em)}: agora não deu para ler de novo.`, ...falta,
    !falta.length && !falhas.length && (total ? "Não falta nada." : "Nada marcado."),
    outras.length && `Há ${outras.length === 1 ? "outra tarefa aberta" : `outras ${outras.length} tarefas abertas`}, para outro dia ou sem data.`,
    proposta ? parte("Proposta de plano, esperando o seu sim em Tarefas", linha.filter((m) => m.bloco && !acabou(m)).map(emLinha)) || "Há uma proposta de plano esperando o seu sim, em Tarefas." : !roteiro && `Ainda não há plano para ${nome}. Diga "me organiza", e eu monto.`,
  ].filter(Boolean).join("\n\n");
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

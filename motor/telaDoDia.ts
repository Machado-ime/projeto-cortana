// O PAINEL TAREFAS: a lista, os vencimentos, a agenda dos próximos 7 dias, as refeições e os
// próximos passos dos projetos em uma leitura só, para a tela ou em texto. Não usa IA. O que não
// puder ser lido vem dizendo que não foi lido, para uma falha nunca parecer um dia livre.

import { maisDias, maiuscula, minutos, minutosDe, montarDia, NOITE, nomeDoDia, porExtenso, quandoVence, REFEICOES, sobras, type DiaNaTela, type Momento, type Refeicoes, type Roteiro, type Tarefa, type Vencimento } from "../frontend/src/motor/tarefas.ts";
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
  const minuto = dia === hoje ? minutosDe(agora) : -1, acabou = (m: Momento) => minutos(m.ate ?? m.de) <= minuto;
  const passos = (dados.projetos?.tarefas ?? []).filter((p) => !p.contem && p.prazo && p.prazo <= dia && (proposta || !roteiro?.blocos.some((b) => b.projeto === p.numero)));
  const comida = refeicoes && !("falha" in refeicoes) ? refeicoes : undefined, daqui = dia === hoje ? REFEICOES.findIndex(([r]) => r === comida?.agora) : 0;
  const pratos = REFEICOES.slice(Math.max(0, daqui)).filter(([r]) => dia !== hoje || !comida?.hoje.find((x) => x.nome === r)?.itens.length)
    .flatMap(([r]) => (comida?.planejadas ?? []).filter((x) => x.dia === dia && x.nome === r).map((x) => `${maiuscula(r)}: ${x.prato}`));
  const parte = (titulo: string, itens: string[]) => itens.length ? `**${titulo}**\n${itens.map((i) => `- ${i}`).join("\n")}` : "";
  const emLinha = (m: Momento) => `${m.ate && minutos(m.de) <= minuto ? `Agora, até ${m.ate}` : `${m.de}${m.ate ? ` às ${m.ate}` : ""}`}: ${m.titulo}${m.lugar ? ` [${m.lugar}]` : ""}${m.conflito ? " (um compromisso entrou neste horário)" : ""}${m.passo ? `. Comece por: ${m.passo}` : ""}`;
  const ficou = dia === hoje ? sobras(dados, roteiros, minuto).itens.filter((s) => s.dia < hoje) : [];
  const horarios = linha.filter((m) => !m.feito && !(proposta && m.bloco));
  const falta = [
    diaTodo.length ? `O dia todo: ${diaTodo.join(", ")}.` : "",
    parte("Horários", horarios.filter((m) => !acabou(m)).map(emLinha)),
    parte("Passou da hora", horarios.filter((m) => acabou(m) && m.tipo !== "compromisso").map((m) => `${m.titulo} (era às ${m.de})`)),
    parte(`Para ${nome}`, [...vencem.filter((v) => !v.resolvido).map((v) => `${v.nome} (${quandoVence(v, hoje)})`),
      ...lista.filter((t) => !t.feita).map((t) => `${t.descricao}${t.prazo && t.prazo < hoje ? ` (atrasada, era ${nomeDoDia(t.prazo, hoje)})` : ""}`)]),
    ficou.length ? parte(`Ficou de ${nomeDoDia(ficou[0].dia, hoje)}`, ficou.map((s) => s.titulo)) : "",
    parte("Projetos", passos.map((p) => `${p.titulo} (${p.projeto}, ${p.prazo! < hoje ? "venceu" : "até"} ${nomeDoDia(p.prazo!, hoje)})`)),
    parte("Rotina", repetem.filter((t) => !t.feita).map((t) => t.descricao)),
    parte("Refeições", pratos),
  ].filter(Boolean);
  return [
    `${maiuscula(porExtenso(dia))}${!total ? "" : !feitas ? `: ${total} para fazer` : feitas < total ? `: ${feitas} de ${total} feitas` : ": tudo feito"}.`, ...falhas, agenda.aviso,
    agenda.em && agora.getTime() - agenda.em > 60_000 && `A agenda é a das ${hora(agenda.em)}: agora não deu para ler de novo.`, ...falta,
    !falta.length && !falhas.length && !total && "Nada marcado.",
    outras.length && `Há ${outras.length === 1 ? "outra tarefa aberta" : `outras ${outras.length} tarefas abertas`}, para outro dia ou sem data.`,
    proposta ? parte("Proposta de plano, esperando o seu sim em Tarefas", linha.filter((m) => m.bloco && !acabou(m)).map(emLinha)) || "Há uma proposta de plano esperando o seu sim, em Tarefas." : !roteiro && (minuto < NOITE ? `Ainda não há plano para ${nome}. Diga "me organiza", e eu monto.` : !roteiros.some((r) => r.dia > hoje) && 'Diga "me organiza", e eu monto o dia de amanhã.'),
  ].filter(Boolean).join("\n\n");
}

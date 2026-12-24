// DIA RUIM: "cancela tudo de hoje". O que falta vai para amanhã em um pedido só, com uma caixa para
// cada coisa. Quem monta a lista é este código: nada fica esquecido nem vai para o dia errado.

import { tool } from "@anthropic-ai/claude-agent-sdk";
import { chave, maisDias, type Tarefa } from "../frontend/src/motor/tarefas.ts";
import type { Aprovacoes, Mudanca } from "./aprovacoes.ts";
import type { Dia } from "./dia.ts";
import { hora } from "./encaixe.ts";
import { limpar, rodar as rodarScript, TAREFAS, type Responder } from "./ferramentas.ts";
import { gravar, type Plano } from "./lista.ts";
import type { Roteiros } from "./roteiro.ts";

/** `aoSoltar`: um item saiu do plano, então o aviso dele sai do sino. */
type Partes = { dia: Pick<Dia, "eventos">; roteiros: Roteiros; plano: Plano; aprovacoes: Aprovacoes; aoSoltar: (id: string) => void; rodar?: typeof rodarScript };

export async function levarODia({ dia, roteiros, plano, aprovacoes, aoSoltar, rodar = rodarScript }: Partes, agora = new Date()): Promise<string> {
  const hoje = chave(agora), amanha = maisDias(hoje, 1).split("-").reverse().join("/");
  const abertas = (JSON.parse(await rodar(TAREFAS, ["json"])) as Tarefa[]).filter((t) => !t.feita).map((t) => ({ ...t, descricao: limpar(t.descricao) }));
  const blocos = roteiros.aFazer(agora), soltar = (ids: string[]) => { roteiros.soltar(ids, agora); ids.forEach(aoSoltar); };
  const vao = abertas.filter((t) => !t.repete && (t.prazo === hoje || t.lembrete?.startsWith(hoje)));
  const mudancas: Mudanca[] = [
    ...vao.map((t) => {
      const aviso = t.lembrete && t.lembrete.slice(0, 10) <= hoje ? t.lembrete.slice(11, 16) : "";
      return { texto: `${t.descricao}: vai para amanhã${aviso && `, com aviso às ${aviso}`}`, fazer: async () => {
        await gravar({ acao: "editar", numero: t.numero, ...(t.prazo === hoje && { prazo: amanha }), ...(aviso && { lembrete: `${amanha} ${aviso}` }) }, plano, rodar);
        soltar(blocos.filter((b) => b.tarefa === t.numero).map((b) => b.id));
        return `Foi para amanhã: ${t.descricao}`;
      } };
    }),
    // A rotina volta sozinha na próxima vez. Só o aviso que ainda tocaria hoje incomoda.
    ...abertas.filter((t) => t.repete && t.lembrete?.startsWith(hoje) && new Date(t.lembrete) > agora).map((t) => ({ texto: `${t.descricao}: sem aviso hoje`,
      fazer: async () => { await rodar(TAREFAS, ["avisado", String(t.numero), t.lembrete!]); return `Sem aviso hoje: ${t.descricao}`; } })),
    ...blocos.filter((b) => !vao.some((t) => t.numero === b.tarefa)).map((b) => ({ texto: `${b.titulo}: sai do plano de hoje`, fazer: async () => { soltar([b.id]); return `Saiu do plano de hoje: ${b.titulo}`; } })),
    ...(roteiros.ver(agora).some((r) => r.dia === hoje && r.estado === "proposta") ? [{ texto: "Proposta de plano para hoje: some", fazer: async () => { await roteiros.agir(hoje, "descartar", {}, agora); return "A proposta de plano sumiu."; } }] : []),
  ];
  const { texto } = mudancas.length ? await aprovacoes.fazer("Levar para amanhã o que falta hoje", mudancas) : { texto: "Não há nada de hoje para levar para amanhã." };
  const rotina = abertas.filter((t) => t.repete && t.prazo === hoje).map((t) => t.descricao);
  const eventos = dia.eventos(agora)?.filter((e) => !e.diaTodo && chave(e.de) === hoje && e.ate > agora);
  return [texto, rotina.length && `A rotina fica como está e volta sozinha na próxima vez: ${rotina.join("; ")}.`,
    !eventos ? "A agenda não foi lida: não diga que o resto do dia está livre." : !eventos.length ? "Não há mais compromisso na agenda de hoje."
      : `Ainda na agenda de hoje, e só ele desmarca: ${eventos.map((e) => `${hora(e.de.getTime())} ${e.titulo}`).join("; ")}.`].filter(Boolean).join("\n");
}

export const ATIVIDADES_DO_DIA_RUIM = { levar_para_amanha: "Juntando o que falta hoje" };
export const ferramentaDoDiaRuim = (partes: Partes, aoMudar: () => void) => (responder: Responder) => [
  tool("levar_para_amanha", "Para o dia que desandou: junta, em um pedido só, tudo o que falta hoje (tarefas, lembretes, avisos da rotina e itens do plano) e propõe tirar de hoje. O código monta a lista; ele desmarca o que quiser manter e aprova na tela. Não mexe na agenda.",
    {}, () => responder(() => levarODia(partes).finally(aoMudar))),
];

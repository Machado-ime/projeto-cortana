// MUDAR A LISTA DE TAREFAS. Na conversa, tudo o que ele pediu vira um pedido só, com uma
// caixa para cada mudança; no painel Tarefas, o clique já é a aprovação. Quem entende as
// datas e grava é o tarefas.py, e o plano do dia acompanha.

import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { Aprovacoes } from "./aprovacoes.ts";
import { limpar, rodar as rodarScript, TAREFAS, type Responder } from "./ferramentas.ts";
import type { Roteiros } from "./roteiro.ts";

const VERBOS = { adicionar: "Adicionar", concluir: "Concluir", reabrir: "Reabrir", editar: "Mudar", apagar: "Apagar" } as const;
const NUMERO = z.number().int().positive();
const MUDANCA = z.object({
  acao: z.enum(Object.keys(VERBOS) as [keyof typeof VERBOS]),
  numero: NUMERO.optional().describe("O da lista. Só `adicionar` não tem."),
  descricao: z.string().min(1).max(300).optional().describe("O texto da tarefa nova ou, em `editar`, o texto novo."),
  prazo: z.string().max(20).nullish().describe('dd/mm/aaaa. Em `editar`, "nenhum" tira.'),
  lembrete: z.string().max(20).nullish().describe('Quando avisar, dd/mm/aaaa hh:mm, só se ele pediu para ser lembrado. Em `editar`, "nenhum" tira.'),
  repete: z.string().max(60).optional().describe('"todo dia", "dias úteis", "toda semana", "todo mês" ou dias como "seg, qua e sex". "não" para de repetir.'),
});
type Mudanca = z.infer<typeof MUDANCA>;
export type Plano = Pick<Roteiros, "acompanhar">;

/** Os argumentos do tarefas.py. O que não veio fica como está. */
function argumentos({ acao, numero, ...m }: Mudanca): string[] {
  const descricao = m.descricao && limpar(m.descricao);
  if (acao === "adicionar" ? numero || !descricao : !numero) throw new Error(acao === "adicionar" ? "Para adicionar, mande a descrição, sem número." : `Para ${acao}, mande o número da tarefa.`);
  if (acao !== "adicionar" && acao !== "editar") {
    if (m.prazo || m.lembrete || m.repete) throw new Error(`Para ${acao}, mande só o número; o resto é em \`editar\`.`);
    return [acao, String(numero)];
  }
  const opcoes = [
    ...(["prazo", "lembrete"] as const).flatMap((c) => !m[c] ? [] : m[c] !== "nenhum" ? [`--${c}=${m[c]}`] : acao === "editar" ? [`--sem-${c}`] : []),
    ...(m.repete ? [`--repete=${limpar(m.repete)}`] : []),
  ];
  return acao === "adicionar" ? [acao, ...opcoes, "--", descricao!] : [acao, String(numero), ...(descricao ? [`--descricao=${descricao}`] : []), ...opcoes];
}

export async function gravar(m: Mudanca, plano: Plano, rodar: typeof rodarScript): Promise<string> {
  const feito = await rodar(TAREFAS, argumentos(m));
  if (m.numero) plano.acompanhar(m.numero, m.acao === "editar" ? { titulo: m.descricao && limpar(m.descricao) } : m.acao === "apagar" ? { apagada: true } : { feito: m.acao === "concluir" });
  return feito;
}

/** Pela conversa: confere todas sem gravar, pede uma vez e faz as que ele deixar marcadas. */
export async function mudarTarefas(pedidas: Mudanca[], plano: Plano, aprovacoes: Aprovacoes, rodar = rodarScript): Promise<string> {
  const apaga = (x: Mudanca) => x.acao === "apagar";
  const mudancas = [...pedidas.filter(apaga), ...pedidas.filter((x) => !apaga(x))]; // o que não tem volta aparece primeiro
  const [m] = mudancas, misturadas = mudancas.some((x) => x.acao !== m.acao);
  const itens = [];
  for (const x of mudancas) {
    try {
      const texto = await rodar(TAREFAS, ["--conferir", ...argumentos(x)]);
      itens.push({ texto: misturadas ? `${VERBOS[x.acao]}: ${texto}` : texto, fazer: () => gravar(x, plano, rodar) });
    } catch (erro) { throw new Error(`NADA FOI ALTERADO: ${(erro as Error).message}${mudancas.length > 1 ? " Corrija e mande todas de novo." : ""}`); }
  }
  const titulo = misturadas ? "Mudar a lista de tarefas" : `${VERBOS[m.acao]} ${mudancas.length > 1 ? `${mudancas.length} tarefas` : "tarefa"}`;
  const { resposta, texto } = await aprovacoes.fazer(titulo, itens, apaga(m) ? "Apagar não dá para desfazer." : undefined);
  // Com a lista à mão, a resposta depois de um "Negar" não descreve o que não aconteceu.
  return resposta === "negado" ? `${texto}\nA lista continua assim:\n${await rodar(TAREFAS, ["listar"])}` : texto;
}

export const ATIVIDADES_DA_LISTA = { listar_tarefas: "Lendo as tarefas", mudar_tarefas: "Preparando as tarefas" };
export const ferramentasDaLista = (plano: Plano, aprovacoes: Aprovacoes, aoMudar: () => void) => (responder: Responder) => [
  tool("listar_tarefas", "Lista as tarefas abertas, com número e prazo.", {}, () => responder(() => rodarScript(TAREFAS, ["listar"])), { annotations: { readOnlyHint: true } }),
  tool("mudar_tarefas", "Adiciona, conclui, reabre, edita (texto, prazo, lembrete, repetição) e apaga tarefas da lista. Mande em uma chamada só tudo o que ele pediu, mesmo misturado: ele vê um pedido, com uma caixa para cada mudança, e aprova na tela.",
    { mudancas: z.array(MUDANCA).min(1).max(20) }, (e) => responder(() => mudarTarefas(e.mudancas, plano, aprovacoes).finally(aoMudar))),
];

// ---------- os cliques do painel ----------

const PRAZO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(), LEMBRETE = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullish();
const CLIQUE = MUDANCA.extend({ prazo: PRAZO, lembrete: LEMBRETE });
const escrito = (iso?: string | null) => iso === null ? "nenhum" : iso && iso.slice(0, 10).split("-").reverse().join("/") + iso.slice(10).replace("T", " "); // 24/12/2026 14:30

export async function mudarNoPainel(clique: unknown, plano: Plano, rodar = rodarScript): Promise<void> {
  const lido = CLIQUE.safeParse(clique);
  if (!lido.success) throw new Error("Confira a tarefa: algum campo não foi entendido.");
  const { prazo, lembrete, ...m } = lido.data;
  await gravar({ ...m, prazo: escrito(prazo), lembrete: escrito(lembrete) }, plano, rodar);
}

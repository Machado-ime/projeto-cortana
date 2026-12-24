// LEMBRETES E VENCIMENTOS PELA CONVERSA. As leituras são livres; o que muda algo
// espera o "Aprovar" da tela, que mostra o texto e a data exatos.

import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { Aprovacoes } from "./aprovacoes.ts";
import type { Avisos } from "./avisos.ts";
import { descricaoDa, limpar, prazoPorExtenso, rodar, TAREFAS, type Responder } from "./ferramentas.ts";

export const VENCIMENTOS = "vencimentos/vencimentos.py";
const REPETE = { nao: "não", mensal: "todo mês", anual: "todo ano" };
type Vencimento = { nome: string; data: string; repete: keyof typeof REPETE };

/** O que a tela mostra enquanto cada ferramenta trabalha. */
export const ATIVIDADES: Record<string, string> = {
  listar_lembretes: "Lendo os lembretes", listar_concluidas: "Lendo as tarefas concluídas", listar_vencimentos: "Lendo os vencimentos",
  adiar_lembrete: "Preparando o lembrete", adicionar_vencimentos: "Preparando os vencimentos", resolver_vencimentos: "Preparando os vencimentos", remover_vencimento: "Preparando o vencimento",
};

/** O que muda por aqui sai do sino: o aviso já foi respondido. */
type Sino = Pick<Avisos, "daTarefa" | "doVencimento">;

export function criarAcoesDeLembretes(aprovacoes: Aprovacoes, sino: Sino) {
  const mudar = async (titulo: string, texto: string, fazer: () => Promise<string>, atencao?: string) => (await aprovacoes.fazer(titulo, [{ texto, fazer }], atencao)).texto;
  const eDepois = async (acao: Promise<string>, depois: () => void) => { const feito = await acao; depois(); return feito; };
  /** A linha da lista: "[2] Luz (qui 10/12/2026, mensal): venceu há 1 dia". */
  const linhas = async (numeros: number[]) => {
    const lista = (await rodar(VENCIMENTOS, ["listar"])).split("\n");
    return numeros.map((numero) => {
      const linha = lista.find((l) => l.startsWith(`[${numero}] `));
      if (!linha) throw new Error(`Não existe vencimento com o número ${numero}.`);
      return { numero, linha };
    });
  };
  return {
    lembretes: () => rodar(TAREFAS, ["lembretes"]),
    concluidas: (dias: number) => rodar(TAREFAS, ["concluidas", "--dias", String(dias)]),
    vencimentos: () => rodar(VENCIMENTOS, ["listar"]),
    async adiar(numero: number, minutos: number) {
      return mudar("Adiar lembrete", `[${numero}] ${await descricaoDa(numero)}\nAdiar: ${minutos} min`, () => eDepois(rodar(TAREFAS, ["adiar", String(numero), String(minutos)]), () => sino.daTarefa(numero)));
    },
    async adicionarVencimentos(vencimentos: Vencimento[]) {
      const itens = vencimentos.map(({ nome, data, repete }) => {
        const texto = limpar(nome);
        if (!texto) throw new Error("O vencimento precisa de um nome.");
        const avisos = `${repete === "nao" ? "30 e 2 dias" : "2 dias"} antes e no dia`;
        return { texto: `${texto}\nData: ${prazoPorExtenso(data)}\nRepete: ${REPETE[repete]}\nAvisos: ${avisos}`, fazer: () => rodar(VENCIMENTOS, ["adicionar", `--repete=${repete}`, "--", texto, data]) };
      });
      return (await aprovacoes.fazer(itens.length > 1 ? `Adicionar ${itens.length} vencimentos` : "Adicionar vencimento", itens)).texto;
    },
    async resolverVencimentos(numeros: number[]) {
      const itens = (await linhas(numeros)).map(({ numero, linha }) => {
        if (linha.endsWith(": resolvido")) throw new Error(`${linha.slice(0, -11)} já está resolvido.`);
        // A data vai junto: se virar o dia antes do Aprovar, ainda é a que ele viu.
        const [, dia, repete] = /(\d\d\/\d\d\/\d{4})(, \w+)?\): [^:]*$/.exec(linha)!, data = dia.split("/").reverse().join("-");
        return { texto: `${linha}\n${repete ? "Volta na próxima data." : "Sai da lista."}`, fazer: () => eDepois(rodar(VENCIMENTOS, ["resolver", String(numero), "--data", data]), () => sino.doVencimento(numero, data)) };
      });
      return (await aprovacoes.fazer(itens.length > 1 ? `Marcar ${itens.length} vencimentos como resolvidos` : "Marcar vencimento como resolvido", itens)).texto;
    },
    async removerVencimento(numero: number) {
      const [{ linha }] = await linhas([numero]);
      return mudar("Remover vencimento", linha, () => eDepois(rodar(VENCIMENTOS, ["remover", String(numero)]), () => sino.doVencimento(numero)), "Não dá para desfazer.");
    },
  };
}

export const ferramentasDeLembretes = (aprovacoes: Aprovacoes, sino: Sino) => (responder: Responder) => {
  const a = criarAcoesDeLembretes(aprovacoes, sino);
  const leitura = { annotations: { readOnlyHint: true } };
  const numero = z.number().int().positive();
  return [
    tool("listar_lembretes", "Lembretes das tarefas abertas, com data e hora.", {}, () => responder(a.lembretes), leitura),
    tool("listar_concluidas", "Tarefas concluídas nos últimos dias, contando hoje.", { dias: z.number().int().min(1).max(366) }, (e) => responder(() => a.concluidas(e.dias)), leitura),
    tool("adiar_lembrete", "Adia o lembrete de uma tarefa. Conta a partir de agora ou, se ele ainda não chegou, a partir dele. O usuário aprova na tela.",
      { numero, minutos: z.number().int().min(1).max(525_600) }, (e) => responder(() => a.adiar(e.numero, e.minutos))),
    tool("listar_vencimentos", "Vencimentos e renovações (seguro, documentos, contas), com a data e os dias que faltam.", {}, () => responder(a.vencimentos), leitura),
    tool("adicionar_vencimentos", "Guarda vencimentos, todos em uma chamada, só com nome e data, nunca número de documento, apólice ou cartão. O usuário aprova na tela.",
      { vencimentos: z.array(z.object({ nome: z.string().min(1).max(120), data: z.string().describe("dd/mm/aaaa. Se repete, pode ser a data original, mesmo passada."), repete: z.enum(["nao", "mensal", "anual"]) })).min(1).max(20) },
      (e) => responder(() => a.adicionarVencimentos(e.vencimentos))),
    tool("resolver_vencimentos", "Marca como já pagos ou renovados, na data que a lista mostra. O que se repete volta na próxima; o único sai da lista. O usuário aprova na tela.",
      { numeros: z.array(numero).min(1).max(20) }, (e) => responder(() => a.resolverVencimentos(e.numeros))),
    tool("remover_vencimento", "Apaga um vencimento e todas as repetições dele. O usuário aprova na tela.", { numero }, (e) => responder(() => a.removerVencimento(e.numero))),
  ];
};

// LEMBRETES E VENCIMENTOS PELA CONVERSA. As leituras são livres; o que muda algo
// espera o "Aprovar" da tela, que mostra o texto e a data exatos.

import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { recusa, type Aprovacoes } from "./aprovacoes.ts";
import { descricaoDa, limpar, prazoPorExtenso, rodar, TAREFAS, type Responder } from "./ferramentas.ts";

export const VENCIMENTOS = "vencimentos/vencimentos.py";
const REPETE = { nao: "não", mensal: "todo mês", anual: "todo ano" };
type Vencimento = { nome: string; data: string; repete: keyof typeof REPETE };

/** O que a tela mostra enquanto cada ferramenta trabalha. */
export const ATIVIDADES: Record<string, string> = {
  listar_lembretes: "Lendo os lembretes", listar_concluidas: "Lendo as tarefas concluídas", listar_vencimentos: "Lendo os vencimentos",
  adiar_lembrete: "Preparando o lembrete", adicionar_vencimentos: "Preparando os vencimentos", remover_vencimento: "Preparando o vencimento",
};

export function criarAcoesDeLembretes(aprovacoes: Aprovacoes) {
  const mudar = async (titulo: string, detalhe: string, script: string, argumentos: string[], atencao?: string) => {
    const r = await aprovacoes.pedir(titulo, detalhe, atencao);
    return r === "aprovado" ? rodar(script, argumentos) : recusa(r);
  };
  return {
    lembretes: () => rodar(TAREFAS, ["lembretes"]),
    concluidas: (dias: number) => rodar(TAREFAS, ["concluidas", "--dias", String(dias)]),
    vencimentos: () => rodar(VENCIMENTOS, ["listar"]),
    async adiar(numero: number, minutos: number) {
      return mudar("Adiar lembrete", `[${numero}] ${await descricaoDa(numero)}\nAdiar: ${minutos} min`, TAREFAS, ["adiar", String(numero), String(minutos)]);
    },
    async adicionarVencimentos(vencimentos: Vencimento[]) {
      const itens = vencimentos.map(({ nome, data, repete }) => {
        const texto = limpar(nome);
        if (!texto) throw new Error("O vencimento precisa de um nome.");
        const avisos = repete === "nao" ? "30 e 2 dias antes" : "2 dias antes";
        return { texto: `${texto}\nData: ${prazoPorExtenso(data)}\nRepete: ${REPETE[repete]}\nAvisos: ${avisos}`, fazer: () => rodar(VENCIMENTOS, ["adicionar", `--repete=${repete}`, "--", texto, data]) };
      });
      return (await aprovacoes.fazer(itens.length > 1 ? `Adicionar ${itens.length} vencimentos` : "Adicionar vencimento", itens)).texto;
    },
    async removerVencimento(numero: number) {
      const linha = (await rodar(VENCIMENTOS, ["listar"])).split("\n").find((l) => l.startsWith(`[${numero}] `));
      if (!linha) throw new Error(`Não existe vencimento com o número ${numero}.`);
      return mudar("Remover vencimento", linha, VENCIMENTOS, ["remover", String(numero)], "Não dá para desfazer.");
    },
  };
}

export const ferramentasDeLembretes = (aprovacoes: Aprovacoes) => (responder: Responder) => {
  const a = criarAcoesDeLembretes(aprovacoes);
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
    tool("remover_vencimento", "Apaga um vencimento, pelo número. O usuário aprova na tela.", { numero }, (e) => responder(() => a.removerVencimento(e.numero))),
  ];
};

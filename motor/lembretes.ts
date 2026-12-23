// LEMBRETES E VENCIMENTOS PELA CONVERSA. As leituras são livres; o que muda algo
// espera o "Aprovar" da tela, que mostra o texto e a data exatos.

import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { recusa, type Aprovacoes } from "./aprovacoes.ts";
import { descricaoDa, limpar, momentoPorExtenso, prazoPorExtenso, rodar, TAREFAS, type Responder } from "./ferramentas.ts";

export const VENCIMENTOS = "vencimentos/vencimentos.py";
const REPETE = { nao: "não", mensal: "todo mês", anual: "todo ano" };

/** O que a tela mostra enquanto cada ferramenta trabalha. */
export const ATIVIDADES: Record<string, string> = {
  listar_lembretes: "Lendo os lembretes", listar_concluidas: "Lendo as tarefas concluídas", listar_vencimentos: "Lendo os vencimentos",
  lembrar_tarefa: "Preparando o lembrete", adiar_lembrete: "Preparando o lembrete", tirar_lembrete: "Preparando o lembrete",
  adicionar_vencimento: "Preparando o vencimento", remover_vencimento: "Preparando o vencimento",
};

export function criarAcoesDeLembretes(aprovacoes: Aprovacoes) {
  const mudar = async (titulo: string, detalhe: string, script: string, argumentos: string[], atencao?: string) => {
    const r = await aprovacoes.pedir(titulo, detalhe, atencao);
    return r === "aprovado" ? rodar(script, argumentos) : recusa(r);
  };
  const tarefa = async (numero: number) => `[${numero}] ${await descricaoDa(numero)}`;
  return {
    lembretes: () => rodar(TAREFAS, ["lembretes"]),
    concluidas: (dias: number) => rodar(TAREFAS, ["concluidas", "--dias", String(dias)]),
    vencimentos: () => rodar(VENCIMENTOS, ["listar"]),
    async lembrar(numero: number, momento: string) {
      return mudar("Marcar lembrete", `${await tarefa(numero)}\nAvisar: ${momentoPorExtenso(momento)}`, TAREFAS, ["lembrar", String(numero), momento]);
    },
    async adiar(numero: number, minutos: number) {
      return mudar("Adiar lembrete", `${await tarefa(numero)}\nAdiar: ${minutos} min`, TAREFAS, ["adiar", String(numero), String(minutos)]);
    },
    async tirar(numero: number) {
      return mudar("Tirar lembrete", `${await tarefa(numero)}\nA tarefa continua na lista.`, TAREFAS, ["tirar-lembrete", String(numero)]);
    },
    async adicionarVencimento(nome: string, data: string, repete: keyof typeof REPETE) {
      const texto = limpar(nome);
      if (!texto) throw new Error("O vencimento precisa de um nome.");
      const avisos = repete === "nao" ? "30 e 2 dias antes" : "2 dias antes";
      return mudar("Adicionar vencimento", `${texto}\nData: ${prazoPorExtenso(data)}\nRepete: ${REPETE[repete]}\nAvisos: ${avisos}`,
        VENCIMENTOS, ["adicionar", `--repete=${repete}`, "--", texto, data]);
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
    tool("lembrar_tarefa", "Marca ou troca a hora de avisar sobre uma tarefa que já existe. O usuário aprova na tela.",
      { numero, momento: z.string().describe("dd/mm/aaaa hh:mm") }, (e) => responder(() => a.lembrar(e.numero, e.momento))),
    tool("adiar_lembrete", "Adia o lembrete de uma tarefa. Conta a partir de agora ou, se ele ainda não chegou, a partir dele. O usuário aprova na tela.",
      { numero, minutos: z.number().int().min(1).max(525_600) }, (e) => responder(() => a.adiar(e.numero, e.minutos))),
    tool("tirar_lembrete", "Tira o lembrete e mantém a tarefa. O usuário aprova na tela.", { numero }, (e) => responder(() => a.tirar(e.numero))),
    tool("listar_vencimentos", "Vencimentos e renovações (seguro, documentos, contas), com a data e os dias que faltam.", {}, () => responder(a.vencimentos), leitura),
    tool("adicionar_vencimento", "Guarda um vencimento, só com nome e data, nunca número de documento, apólice ou cartão. O usuário aprova na tela.",
      { nome: z.string().min(1).max(120), data: z.string().describe("dd/mm/aaaa. Se repete, pode ser a data original, mesmo passada."), repete: z.enum(["nao", "mensal", "anual"]) },
      (e) => responder(() => a.adicionarVencimento(e.nome, e.data, e.repete))),
    tool("remover_vencimento", "Apaga um vencimento, pelo número. O usuário aprova na tela.", { numero }, (e) => responder(() => a.removerVencimento(e.numero))),
  ];
};

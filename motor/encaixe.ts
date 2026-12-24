// ENCAIXAR TAREFAS NOS ESPAÇOS LIVRES. O código faz a conta e diz o que não cabe; o
// Claude só escolhe o que pedir e mostra. Não grava nada: cada horário aceito vira um
// cartão da Google Agenda.

import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { duracao, lerEventos, type Evento } from "./dia.ts";
import { limpar, prazoPorExtenso, rodar, type Responder } from "./ferramentas.ts";

const MINUTO = 60_000;
export const FOLGA = 10; // minutos entre um bloco e o seguinte
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const ATIVIDADES_DO_ENCAIXE = { encaixar_tarefas: "Procurando horários livres" };
export type Item = { nome: string; minutos: number; ate?: string };
export type Janela = { de: string; ate: string; pausa?: [string, string]; dias: number; fimDeSemana: boolean; desde?: Date };
export type Espaco = { de: number; ate: number };

const dois = (n: number) => String(n).padStart(2, "0");
export const no = (dia: Date, hora: string) => new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), Number(hora.slice(0, 2)), Number(hora.slice(3))).getTime();
const mostrar = (ms: number) => { const d = new Date(ms); return `${DIAS[d.getDay()]} ${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()}`; };
export const hora = (ms: number) => { const d = new Date(ms); return `${dois(d.getHours())}:${dois(d.getMinutes())}`; };

/** Tira de cada espaço o que está ocupado. */
function tirar(espacos: Espaco[], ocupado: Espaco): Espaco[] {
  return espacos.flatMap((e) => (ocupado.ate <= e.de || ocupado.de >= e.ate ? [e]
    : [{ de: e.de, ate: ocupado.de }, { de: ocupado.ate, ate: e.ate }].filter((x) => x.ate > x.de)));
}

/** Os espaços livres da janela, de agora em diante. */
export function espacos(ocupados: Espaco[], j: Janela, agora: Date): Espaco[] {
  if (j.de >= j.ate) throw new Error("O começo da janela precisa ser antes do fim.");
  // O próximo múltiplo de 5 minutos: ninguém começa às 14:03.
  const inicio = Math.ceil(agora.getTime() / (5 * MINUTO)) * 5 * MINUTO;
  const primeiro = j.desde ?? agora;
  let livres: Espaco[] = [];
  for (let n = 0; n < j.dias; n++) {
    const dia = new Date(primeiro.getFullYear(), primeiro.getMonth(), primeiro.getDate() + n);
    if (!j.fimDeSemana && dia.getDay() % 6 === 0) continue;
    const doDia = [{ de: Math.max(no(dia, j.de), inicio), ate: no(dia, j.ate) }].filter((e) => e.ate > e.de);
    livres.push(...(j.pausa ? tirar(doDia, { de: no(dia, j.pausa[0]), ate: no(dia, j.pausa[1]) }) : doDia));
  }
  for (const o of ocupados) livres = tirar(livres, o);
  return livres;
}

/** Põe cada item no primeiro espaço em que ele cabe, na ordem recebida. */
export function distribuir<T extends { minutos: number }>(itens: T[], livres: Espaco[], limite: (i: T) => number = () => Infinity): { marcados: (Espaco & { item: T })[]; fora: { item: T; maior: number }[] } {
  const marcados: (Espaco & { item: T })[] = [], fora: { item: T; maior: number }[] = [];
  for (const item of itens) {
    const servem = livres.map((e) => ({ de: e.de, ate: Math.min(e.ate, limite(item)) }));
    const lugar = servem.find((e) => e.ate - e.de >= item.minutos * MINUTO);
    if (!lugar) { fora.push({ item, maior: Math.max(0, ...servem.map((e) => e.ate - e.de)) }); continue; }
    const bloco = { de: lugar.de, ate: lugar.de + item.minutos * MINUTO };
    marcados.push({ ...bloco, item });
    livres = tirar(livres, { de: bloco.de, ate: bloco.ate + FOLGA * MINUTO });
  }
  return { marcados: marcados.sort((a, b) => a.de - b.de), fora };
}

export const ocupam = (eventos: Evento[]): Espaco[] => eventos.filter((e) => !e.livre).map((e) => ({ de: e.de.getTime(), ate: e.ate.getTime() }));

export function encaixar(itens: Item[], eventos: Evento[], j: Janela, agora: Date): string {
  const limite = (i: Item) => { if (!i.ate) return Infinity; prazoPorExtenso(i.ate); const [d, m, a] = i.ate.split("/").map(Number); return new Date(a, m - 1, d + 1).getTime(); };
  // Quem vence antes escolhe antes; no empate, a maior, que é mais difícil de encaixar.
  const ordem = itens.map((i) => ({ i, ate: limite(i) })).sort((a, b) => (a.ate === b.ate ? b.i.minutos - a.i.minutos : a.ate - b.ate)).map((x) => x.i);
  const { marcados, fora } = distribuir(ordem, espacos(ocupam(eventos), j, agora), limite);
  const diaTodo = eventos.filter((e) => e.diaTodo && e.livre).map((e) => `- ${mostrar(e.de.getTime())}: ${e.titulo}`);
  return [
    `SUGESTÃO, NADA FOI MARCADO. Janela: ${j.de} às ${j.ate}${j.pausa ? `, sem ${j.pausa[0]} às ${j.pausa[1]}` : ""}, ${j.dias} ${j.dias === 1 ? "dia" : "dias"} a partir de hoje${j.fimDeSemana ? "" : ", sem fim de semana"}.`,
    ...marcados.map((b) => `- ${mostrar(b.de)}, ${hora(b.de)} às ${hora(b.ate)}: ${limpar(b.item.nome)}`),
    fora.length ? `NÃO COUBE EM UM BLOCO SÓ:\n${fora.map(({ item: i, maior }) => `- ${limpar(i.nome)}: precisa de ${duracao(i.minutos * MINUTO)}${i.ate ? ` até ${prazoPorExtenso(i.ate)}` : ""}; o maior espaço livre é de ${duracao(maior)}.`).join("\n")}` : "",
    diaTodo.length ? `Compromissos de dia inteiro não bloquearam horário; confira:\n${diaTodo.join("\n")}` : "",
  ].filter(Boolean).join("\n");
}

const HORA = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const ferramentaDeEncaixe = (responder: Responder) => [
  tool("encaixar_tarefas", "Acha horários livres na agenda para tarefas com duração conhecida e diz o que não cabe antes do prazo. Só sugere, não grava. Padrão: dias úteis, das 08:00 às 18:00, sem 12:00 às 14:00.",
    { itens: z.array(z.object({ nome: z.string().min(1).max(200), minutos: z.number().int().min(10).max(600), ate: z.string().optional().describe("Prazo, dd/mm/aaaa.") })).min(1).max(12),
      dias: z.number().int().min(1).max(31).optional().describe("Quantos dias olhar, contando hoje. Padrão 7."),
      de: HORA.optional().describe("Começo da janela de cada dia, hh:mm."), ate: HORA.optional().describe("Fim da janela, hh:mm."),
      fim_de_semana: z.boolean().optional() },
    (e) => responder(async () => {
      const agora = new Date(), dias = e.dias ?? 7;
      const texto = await rodar("agenda/agenda.py", [dias > 7 ? "mes" : "semana", "--json"]);
      if (/^Aviso:/m.test(texto)) throw new Error("Há compromissos que não consegui entender na agenda; não dá para garantir que os horários estão livres.");
      const eventos = lerEventos(texto);
      const padrao = !e.de && !e.ate;
      return encaixar(e.itens, eventos, { de: e.de ?? "08:00", ate: e.ate ?? "18:00", ...(padrao && { pausa: ["12:00", "14:00"] as [string, string] }), dias, fimDeSemana: e.fim_de_semana ?? false }, agora);
    }), { annotations: { readOnlyHint: true } }),
];

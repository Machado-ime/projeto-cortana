// COMPROMISSO NOVO: prepara o convite da Google Agenda já preenchido e confere os
// conflitos. Não grava nada: quem salva é o usuário, na página do Google. O
// endereço é montado aqui, nunca pelo modelo.

import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { limpar, prazoPorExtenso, rodar, type Responder } from "./ferramentas.ts";

/**
 * O cartão do HUD. `livres` é o que a Google Agenda marca como livre: aparece, mas
 * não é conflito. `conferido` diz se a agenda inteira do período foi lida.
 */
export type Compromisso = { titulo: string; quando: string; local: string; conflitos: string[]; livres: string[]; conferido: boolean; motivo?: string; link: string };
export type Pedido = { titulo: string; inicio: string; fim: string; local?: string };

const DIA = 86_400_000;
const DIAS = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];
const doisDigitos = (n: number) => String(n).padStart(2, "0");
const diaMes = (d: Date) => `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}`;
const maisDias = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const compacta = (d: Date) => `${d.getFullYear()}${doisDigitos(d.getMonth() + 1)}${doisDigitos(d.getDate())}`;

/** Lê "dd/mm/aaaa" ou "dd/mm/aaaa hh:mm". Sem hora, é um compromisso de dia inteiro. */
function ler(texto: string): { data: Date; hora?: string; extenso: string } {
  const m = /^(\d{2}\/\d{2}\/\d{4})(?: (([01]\d|2[0-3]):([0-5]\d)))?$/.exec(texto.trim());
  if (!m) throw new Error(`"${texto}" precisa estar no formato dd/mm/aaaa hh:mm, ou dd/mm/aaaa se for o dia inteiro.`);
  const extenso = prazoPorExtenso(m[1]);
  const [d, mes, a] = m[1].split("/").map(Number);
  return { data: new Date(a, mes - 1, d, Number(m[3] ?? 0), Number(m[4] ?? 0)), hora: m[2], extenso };
}

/** Um pedaço de "agenda.py mes --json". Sem hora, é o dia inteiro; "24:00" é o fim do dia. */
export type Marcado = { dia: string; inicio: string | null; fim: string | null; titulo: string; lugar: string; livre: boolean };

/**
 * O que já existe no período. `fim` não entra: um compromisso que começa às 15h não
 * conflita com outro que termina às 15h.
 */
export function acharConflitos(agenda: Marcado[], inicio: Date, fim: Date): { conflitos: string[]; livres: string[] } {
  const conflitos: string[] = [], livres: string[] = [];
  for (const m of agenda) {
    const [ano, mes, dia] = m.dia.split("-").map(Number);
    const as = (hora: string) => new Date(ano, mes - 1, dia, Number(hora.slice(0, 2)), Number(hora.slice(3)));
    const comeca = as(m.inicio ?? "00:00"), termina = as(m.fim ?? "24:00");
    // O que não tem duração ainda ocupa o seu minuto.
    if (comeca >= fim || Math.max(termina.getTime(), comeca.getTime() + 60_000) <= inicio.getTime()) continue;
    const horario = !m.inicio ? "dia todo" : m.inicio === m.fim ? m.inicio : `${m.inicio}-${m.fim}`;
    (m.livre ? livres : conflitos).push(`${DIAS[comeca.getDay()]} ${diaMes(comeca)}, ${horario}: ${m.titulo}${m.lugar && `  [${m.lugar}]`}`);
  }
  return { conflitos, livres };
}

export async function prepararCompromisso(p: Pedido, lerMes: () => Promise<string> = () => rodar("agenda/agenda.py", ["mes", "--json"]), agora = new Date()): Promise<Compromisso> {
  const titulo = limpar(p.titulo), local = limpar(p.local ?? "");
  if (!titulo) throw new Error("O compromisso precisa de um título.");
  const de = ler(p.inicio), ate = ler(p.fim);
  if (!de.hora !== !ate.hora) throw new Error("Informe a hora no início e no fim, ou em nenhum dos dois.");
  const diaInteiro = !de.hora;
  // Para a Google Agenda, o fim de um compromisso de dia inteiro é o dia seguinte ao último.
  const fim = diaInteiro ? maisDias(ate.data, 1) : ate.data;
  if (fim <= de.data) throw new Error("O fim precisa ser depois do início.");
  if (fim.getTime() - de.data.getTime() > 31 * DIA) throw new Error("O compromisso passa de 31 dias. Confira as datas.");
  if (diaInteiro ? de.data < maisDias(agora, 0) : de.data <= agora) throw new Error(`${de.extenso}${de.hora ? ` ${de.hora}` : ""} já passou.`);

  const mesmoDia = de.extenso === ate.extenso;
  const quando = diaInteiro ? (mesmoDia ? `${de.extenso}, dia inteiro` : `${de.extenso} a ${ate.extenso}, dia inteiro`)
    : mesmoDia ? `${de.extenso}, das ${de.hora} às ${ate.hora}` : `${de.extenso} ${de.hora} até ${ate.extenso} ${ate.hora}`;
  const marca = (d: Date) => compacta(d) + (diaInteiro ? "" : `T${doisDigitos(d.getHours())}${doisDigitos(d.getMinutes())}00`);
  const link = `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: "TEMPLATE", text: titulo, dates: `${marca(de.data)}/${marca(fim)}`,
    ctz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(local && { location: local }),
  })}`;

  // Sem a leitura completa, o cartão diz que não conferiu: silêncio pareceria "livre".
  let achados = { conflitos: [] as string[], livres: [] as string[] }, motivo: string | undefined;
  const alcance = maisDias(agora, 31);
  if (de.data >= alcance) motivo = "a data está além dos 31 dias que consigo ler";
  else {
    try {
      const linhas = (await lerMes()).split("\n");
      const avisos = linhas.filter((l) => l.startsWith("Aviso:")); // compromisso que o leitor pulou
      achados = acharConflitos(JSON.parse(linhas.filter((l) => !avisos.includes(l)).join("\n")), de.data, fim);
      if (avisos.length) motivo = "há compromissos na agenda que não consegui entender";
      if (fim > alcance) motivo = "parte do período está além dos 31 dias que consigo ler";
    } catch { motivo = "não consegui ler a agenda"; }
  }
  return { titulo, quando, local, ...achados, conferido: !motivo, ...(motivo && { motivo }), link };
}

/** O texto que fica na conversa, para quem não vê o cartão e para o contexto do Claude. */
export function emTexto(c: Compromisso): string {
  return [`Compromisso para você salvar: ${c.titulo}`, c.quando, c.local && `Local: ${c.local}`,
    ...c.conflitos.map((x) => `Já existe: ${x}`), ...c.livres.map((x) => `Marcado como livre, não é conflito: ${x}`),
    c.motivo && `Conflitos não conferidos: ${c.motivo}.`].filter(Boolean).join("\n");
}

export const ferramentasDeCompromissos = (mostrar: (c: Compromisso) => void) => (responder: Responder) => [
  tool("preparar_compromisso", "Prepara um compromisso NOVO e confere os conflitos. Mostra na tela um cartão com o botão que abre a Google Agenda já preenchida; quem salva é o usuário. Não cria nada e não serve para mudar ou apagar.",
    { titulo: z.string().min(1).max(200), inicio: z.string().describe("dd/mm/aaaa hh:mm, ou dd/mm/aaaa se for o dia inteiro."),
      fim: z.string().describe("No mesmo formato do início. Se for o dia inteiro, o último dia."), local: z.string().max(300).optional() },
    (e) => responder(async () => {
      const c = await prepararCompromisso(e);
      mostrar(c);
      return `NADA FOI CRIADO. O cartão com o botão já está na tela; não escreva links nem repita todos os dados.\n${emTexto(c)}`
        + `${c.conferido && !c.conflitos.length ? "\nNenhum conflito na agenda lida." : ""}\nDiga que falta ele abrir e salvar na Google Agenda, e avise dos conflitos, se houver.`;
    })),
];

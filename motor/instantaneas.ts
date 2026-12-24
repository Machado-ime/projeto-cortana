// AS RESPOSTAS INSTANTÂNEAS: perguntas simples sobre o dia, a agenda, as tarefas e
// os vencimentos, respondidas direto dos dados, sem chamar o Claude. Só vale se a
// frase inteira for reconhecida; qualquer palavra a mais vai para o Claude.

import { rodar as rodarScript, TAREFAS } from "./ferramentas.ts";
import { VENCIMENTOS } from "./lembretes.ts";

type Parte = { titulo: string; script: string; argumentos: string[] };
/** `dia`: o dia inteiro, como no painel Tarefas (telaDoDia.ts). `partes`: o que os scripts mostram. */
export type Instantanea = { atividade: string } & ({ dia: "hoje" | "amanha" } | { partes: Parte[] });

const agenda = (titulo: string, periodo: string): Parte => ({ titulo, script: "agenda/agenda.py", argumentos: [periodo] });
const AGENDAS: Record<string, Parte> = { hoje: agenda("Agenda de hoje", "hoje"), amanha: agenda("Agenda de amanhã", "amanha"), semana: agenda("Agenda de hoje e dos próximos 6 dias", "semana") };

const MOSTRE = "(?:(?:quais|qual)(?: sao| e)? |(?:me )?(?:mostra|mostre|lista|liste|listar|ver) )?";
const QUANDO = "(?:(?:de|para|pra) )?(?:(?:da|na|a|essa|esta|nessa|nesta|dessa|desta) )?(?<quando>hoje|amanha|semana)";
const O_QUE = "(?:o que|oque|o q|que)(?: e que)? (?:eu )?";
const frase = (...formas: string[]) => formas.map((f) => new RegExp(`^${f}$`));

const DO_DIA = frase(
  `${O_QUE}(?:tenho|tem|preciso|falta)(?: (?:para|pra|que|de))?(?: eu)?(?: fazer)?(?: (?:para|pra))? (?<quando>hoje|amanha)`,
  `${MOSTRE}(?:as )?(?:minhas )?(?:tarefas|pendencias) (?:de|para|pra) (?<quando>hoje|amanha)`,
);
const DA_AGENDA = frase(
  `${MOSTRE}(?:a )?(?:minha )?agenda ${QUANDO}`,
  `${O_QUE}(?:tenho|tem) na (?:minha )?agenda ${QUANDO}`,
  `${O_QUE}tenho (?:marcado |agendado )?${QUANDO}(?: na (?:minha )?agenda)?`,
  `${MOSTRE}(?:os )?(?:meus )?compromissos (?:(?:que )?(?:eu )?tenho )?${QUANDO}`,
  `(?:eu )?tenho (?:algum compromisso|compromissos?|algo|alguma coisa) (?:marcad[ao] )?${QUANDO}(?: na (?:minha )?agenda)?`,
);
const DAS_TAREFAS = frase(
  `${MOSTRE}(?:as )?(?:minhas )?(?:tarefas|pendencias)(?: pendentes| abertas| em aberto)?`,
  `quais tarefas (?:eu )?tenho(?: pendentes| abertas| em aberto)?`,
  `${MOSTRE}(?:a )?(?:minha )?lista de tarefas`,
  `${O_QUE}(?:tenho|preciso) (?:(?:para|pra|que|de) )?fazer`,
);
const DOS_VENCIMENTOS = frase(`${MOSTRE}(?:os )?(?:meus )?(?:proximos )?vencimentos`, `o que (?:esta (?:para|pra) vencer|vai vencer)`);

const ABREVIADAS: Record<string, string> = { hj: "hoje", amn: "amanha", amnh: "amanha", q: "que", oq: "oque", vc: "voce", pf: "por favor", pfv: "por favor", pfvr: "por favor" };

/** Sem acento, pontuação, cumprimento, nem o "Cortana" que a voz às vezes entende como "cortando". */
export function normalizar(texto: string): string {
  const palavras = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[.,;:!?…"]+/g, " ").trim().split(/\s+/);
  return palavras.map((p) => ABREVIADAS[p] ?? p).join(" ")
    .replace(/^(?:(?:oi|ola|ei|opa|bom dia|boa tarde|boa noite|cortana|cortando)(?: |$))+/, "").replace(/(?: por favor| cortana)+$/, "");
}

export function reconhecer(texto: string): Instantanea | undefined {
  if (texto.length > 120) return undefined;
  const t = normalizar(texto);
  const quando = (formas: RegExp[]) => formas.map((r) => r.exec(t)?.groups?.quando).find(Boolean);
  const dia = quando(DO_DIA), agendado = quando(DA_AGENDA);
  if (dia) return { atividade: "Lendo o seu dia", dia: dia as "hoje" | "amanha" };
  if (agendado) return { atividade: "Lendo a agenda", partes: [AGENDAS[agendado]] };
  const serve = (formas: RegExp[]) => formas.some((r) => r.test(t));
  if (serve(DAS_TAREFAS)) return { atividade: "Lendo as tarefas", partes: [{ titulo: "Tarefas abertas", script: TAREFAS, argumentos: ["listar"] }] };
  if (serve(DOS_VENCIMENTOS)) return { atividade: "Lendo os vencimentos", partes: [{ titulo: "Vencimentos", script: VENCIMENTOS, argumentos: ["listar"] }] };
  return undefined;
}

const DIAS: Record<string, string> = { SEG: "Segunda", TER: "Terça", QUA: "Quarta", QUI: "Quinta", SEX: "Sexta", "SÁB": "Sábado", DOM: "Domingo" };

/** Troca o alinhamento por espaços dos scripts por títulos e listas. Não muda os dados. */
export function arrumar(saida: string): string {
  return saida.split("\n").map((linha) => {
    const dia = /^(\S{3}) (\d\d\/\d\d.*)$/.exec(linha);
    if (dia && DIAS[dia[1]]) return `**${DIAS[dia[1]]}, ${dia[2]}**`;
    if (/^( {2}|\[\d)/.test(linha)) return `- ${linha.trim().replace(/^(\d\d:\d\d)-(\d\d:\d\d) +/, "$1 às $2: ").replace(/^(dia todo|\d\d:\d\d) {2,}/, "$1: ").replace(/ {2,}/g, " ")}`;
    return /^[\p{Lu}\d ]+$/u.test(linha) ? `**${linha}**` : linha;
  }).join("\n");
}

/** Uma leitura que falha aparece como falha, nunca como dia vazio. Se todas falham, é erro. */
export async function responderDireto(partes: Parte[], rodar = rodarScript): Promise<string> {
  const lidas = await Promise.allSettled(partes.map((p) => rodar(p.script, p.argumentos)));
  if (lidas.every((l) => l.status === "rejected")) throw new Error(lidas.map((l) => (l as PromiseRejectedResult).reason.message).join(" "));
  return lidas.map((l, i) => `${partes[i].titulo}:\n\n${l.status === "fulfilled" ? arrumar(l.value) : `Não consegui ler. ${l.reason.message}`}`).join("\n\n");
}

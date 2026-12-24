// AS RESPOSTAS INSTANTÂNEAS: perguntas simples sobre o dia, a agenda, as tarefas, os
// vencimentos, o tempo e a hora, respondidas direto dos dados, sem chamar o Claude. Só vale
// se a frase inteira for reconhecida; qualquer palavra a mais vai para o Claude.

import { normalizar } from "../frontend/src/motor/comandos.ts";
import { chave, maiuscula, nomeDoDia, porExtenso } from "../frontend/src/motor/tarefas.ts";
import { rodar as rodarScript, TAREFAS } from "./ferramentas.ts";
import { VENCIMENTOS } from "./lembretes.ts";

type Leitura = { script: string; argumentos: string[]; titulo?: string };
/** `dia`: o dia inteiro, como no painel Tarefas (telaDoDia.ts). `pronta`: não precisa ler nada. As outras mostram o que um script leu. */
export type Instantanea = { atividade: string } & ({ dia: "hoje" | "amanha" } | { pronta: string } | Leitura);

const QUANDO_DA_AGENDA: Record<string, string> = { hoje: "hoje", amanha: "amanhã", semana: "hoje nem nos próximos 6 dias" };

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

const DO_TEMPO = frase(
  `(?:sera que )?vai (?:chover|ter chuva|fazer (?:sol|frio|calor))(?: (?<quando>hoje|amanha))?`,
  `(?:como|qual)(?: (?:e|esta|ta|vai estar|fica|vai ficar))? (?:[ao] )?(?:tempo|clima|previsao(?: do tempo)?)(?: ${QUANDO})?`,
  `(?:a )?previsao(?: do tempo)?(?: ${QUANDO})?`,
  `(?:o )?(?:tempo|clima) ${QUANDO}`,
);
const DA_HORA = frase("que horas sao(?: agora)?", "(?:me )?(?:diz|diga|fala|fale) as horas");
const DA_DATA = frase("que dia(?: do mes| da semana)? e hoje", "hoje e que dia(?: do mes| da semana)?", "qual(?: e)? a data de hoje", "(?:em )?que dia estamos");

function horaDeAgora(agora: Date): string {
  const h = agora.getHours(), minutos = agora.getMinutes();
  if (!h) return `É meia-noite${minutos ? ` e ${minutos}` : ""}.`;
  return `${h === 1 ? "É" : "São"} ${agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.`;
}

export function reconhecer(texto: string, agora = new Date()): Instantanea | undefined {
  if (texto.length > 120) return undefined;
  const t = normalizar(texto);
  const quando = (formas: RegExp[]) => formas.map((r) => r.exec(t)?.groups?.quando).find(Boolean);
  const dia = quando(DO_DIA), agendado = quando(DA_AGENDA);
  if (dia) return { atividade: "Lendo o seu dia", dia: dia as "hoje" | "amanha" };
  if (agendado) return { atividade: "Lendo a agenda", script: "agenda/agenda.py", argumentos: [agendado], ...(agendado === "semana" && { titulo: "Hoje e os próximos 6 dias" }) };
  const serve = (formas: RegExp[]) => formas.some((r) => r.test(t));
  if (serve(DAS_TAREFAS)) return { atividade: "Lendo as tarefas", script: TAREFAS, argumentos: ["listar"] };
  if (serve(DOS_VENCIMENTOS)) return { atividade: "Lendo os vencimentos", script: VENCIMENTOS, argumentos: ["listar"] };
  if (serve(DO_TEMPO)) return { atividade: "Vendo a previsão do tempo", script: "resumo/resumo.py", argumentos: ["clima", quando(DO_TEMPO) ?? "hoje"] };
  if (serve(DA_HORA)) return { atividade: "Olhando o relógio", pronta: horaDeAgora(agora) };
  if (serve(DA_DATA)) return { atividade: "Olhando o calendário", pronta: `Hoje é ${porExtenso(chave(agora))}.` };
  return undefined;
}

const DIAS: Record<string, string> = { SEG: "Segunda", TER: "Terça", QUA: "Quarta", QUI: "Quinta", SEX: "Sexta", "SÁB": "Sábado", DOM: "Domingo" };

const DATA = String.raw`\p{L}{3} \d\d/\d\d/\d{4}`; // "qui 24/12/2026"
const NOTAS = new RegExp(String.raw` \((?=prazo|lembrete)(?:prazo: (${DATA})(?:, )?)?(.*?)(?:(?:, )?lembrete: (${DATA}) (\d\d:\d\d))?\)$`, "u");
const FEITA = new RegExp(String.raw`^(${DATA}) {2}\[\d+\] (.*?)(?: \((\d+ vezes)\))?(?: \(prazo: .*\))?$`, "u");

/** Do texto dos scripts para a tela: títulos e listas, as datas como se fala e sem os números das
 *  tarefas, que só servem aos programas. Não muda os dados. */
export function arrumar(saida: string, hoje = chave(new Date())): string {
  const iso = (data: string) => data.slice(-10).split("/").reverse().join("-");
  // Na lista de hoje, "(prazo: qui 24/12/2026, todo dia, lembrete: qui 24/12/2026 18:30)" vira "(todo dia, às 18:30)".
  const notas = (_: string, prazo?: string, repete?: string, avisar?: string, hora?: string) => {
    const lembrete = avisar && iso(avisar), dia = prazo ? iso(prazo) : lembrete! >= hoje ? lembrete : undefined;
    const juntas = [dia && dia !== hoje && nomeDoDia(dia, hoje), repete, lembrete && (lembrete === dia ? `às ${hora}` : `lembrete ${nomeDoDia(lembrete, hoje)} às ${hora}`)].filter(Boolean).join(", ");
    return juntas && ` (${juntas})`;
  };
  const semAno = new RegExp(String.raw`(\p{L}{3} \d\d/\d\d)/${hoje.slice(0, 4)}`, "gu");
  const item = (t: string) => `- ${t.trim().replace(/^\[\d+\] /, "").replace(NOTAS, notas).replace(semAno, "$1")
    .replace(/^(\d\d:\d\d)-(\d\d:\d\d) +/, "$1 às $2: ").replace(/^(\d\d:\d\d) {2,}/, "$1: ").replace(/^dia todo +/, "O dia todo: ").replace(/ {2,}/g, " ")}`;
  return saida.split("\n").map((linha) => {
    const dia = /^(\S{3}) (\d\d\/\d\d.*)$/.exec(linha), feita = FEITA.exec(linha);
    if (feita) return `- ${feita[2]} (${feita[3] ? `${feita[3]}, a última ` : ""}${nomeDoDia(iso(feita[1]), hoje)})`;
    if (dia && DIAS[dia[1]]) return `**${DIAS[dia[1]]}, ${dia[2]}**`;
    return /^( {2}|\[\d)/.test(linha) ? item(linha) : /^[\p{Lu}\d ]+$/u.test(linha) ? `**${maiuscula(linha.toLowerCase())}**` : linha;
  }).join("\n");
}

/** Uma leitura que falha é erro, nunca dia vazio. */
export async function responderDireto(pergunta: { pronta: string } | Leitura, rodar = rodarScript): Promise<string> {
  if ("pronta" in pergunta) return pergunta.pronta;
  const { script, argumentos, titulo } = pergunta;
  const texto = arrumar(await rodar(script, argumentos)).replace("nesse período", QUANDO_DA_AGENDA[argumentos[0]] ?? "nesse período");
  return titulo && texto.includes("\n") ? `${titulo}:\n\n${texto}` : texto;
}

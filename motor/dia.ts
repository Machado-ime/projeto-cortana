// O DIA, SEMPRE À MÃO: agenda de hoje e de amanhã e tarefas com prazo perto. Vai
// junto com a mensagem, para o Claude saber quanto falta para o próximo compromisso
// sem gastar uma leitura, e permite avisar antes de cada um. As contas de tempo são
// feitas aqui, não pelo modelo.

import { limpar, rodar as rodarScript, TAREFAS } from "./ferramentas.ts";

export type Evento = { de: Date; ate: Date; diaTodo: boolean; titulo: string };

const MINUTO = 60_000;
const RELER = 10 * MINUTO; // a agenda; as tarefas são lidas na hora
const TENTAR = 2 * MINUTO; // depois de uma falha
const VALE = 30 * MINUTO; // leitura mais velha que isso não é mostrada
const ANTES = 15 * MINUTO; // quando avisar de um compromisso
const FIM_DO_DIA = 23; // até onde os espaços livres são contados
const MAXIMO_DE_TAREFAS = 8;

const hora = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const maisDias = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const duracao = (ms: number) => {
  const m = Math.round(ms / MINUTO), h = Math.floor(m / 60);
  return [h && `${h} h`, (m % 60 || !h) && `${m % 60} min`].filter(Boolean).join(" ");
};

/** Entende o texto de "agenda.py semana". Uma linha estranha é erro, nunca dia livre. */
export function lerEventos(texto: string, agora: Date): Evento[] {
  const eventos: Evento[] = [];
  let dia: Date | undefined;
  for (const linha of texto.split("\n")) {
    const titulo = /^\p{Lu}{3} (\d\d)\/(\d\d)/u.exec(linha);
    if (titulo) {
      // O texto não traz o ano: o dia é um dos próximos, talvez já no ano que vem.
      dia = new Date(agora.getFullYear(), Number(titulo[2]) - 1, Number(titulo[1]));
      if (dia < maisDias(agora, 0)) dia.setFullYear(dia.getFullYear() + 1);
      continue;
    }
    const m = /^ {2}(?:dia todo|(\d\d):(\d\d)(?:-(\d\d):(\d\d))?) +(.+)$/.exec(linha);
    if (m && dia) {
      const em = (h: string, min: string) => new Date(dia!.getFullYear(), dia!.getMonth(), dia!.getDate(), Number(h), Number(min));
      const de = m[1] ? em(m[1], m[2]) : dia;
      const ate = !m[1] ? maisDias(dia, 1) : m[3] ? em(m[3], m[4]) : de;
      // "20:00-00:00" termina na meia-noite seguinte.
      eventos.push({ de, ate: ate < de ? maisDias(dia, 1) : ate, diaTodo: !m[1], titulo: limpar(m[5]) });
    } else if (linha.trim() && linha !== "Nenhum compromisso nesse período.") throw new Error("a agenda veio em um formato que não entendi");
  }
  return eventos;
}

/** Os espaços de pelo menos meia hora sem compromisso, de agora até as 23h. */
export function espacosLivres(eventos: Evento[], agora: Date): { de: Date; ate: Date }[] {
  const fim = new Date(maisDias(agora, 0).setHours(FIM_DO_DIA));
  const livres = [];
  let desde = agora;
  for (const e of eventos.filter((x) => !x.diaTodo && x.ate > agora && x.de < fim).sort((a, b) => a.de.getTime() - b.de.getTime())) {
    if (e.de.getTime() - desde.getTime() >= 30 * MINUTO) livres.push({ de: desde, ate: e.de });
    if (e.ate > desde) desde = e.ate;
  }
  if (fim.getTime() - desde.getTime() >= 30 * MINUTO) livres.push({ de: desde, ate: fim });
  return livres;
}

const linhaDo = (e: Evento) => `${e.diaTodo ? "dia todo" : e.de < e.ate ? `${hora(e.de)}-${e.ate.getHours() + e.ate.getMinutes() ? hora(e.ate) : "24:00"}` : hora(e.de)} ${e.titulo}`;

/** Atrasadas, de hoje e dos próximos 7 dias, e quantas são as outras. */
export function tarefasPerto(lista: string): string {
  if (lista === "Nenhuma tarefa aberta.") return "Tarefas: nenhuma aberta.";
  const linhas = lista.split("\n").filter((l) => l.trim() && !l.startsWith("Aviso:"));
  const perto: string[] = [];
  let grupo = "", total = 0;
  for (const l of linhas) {
    if (!l.startsWith("  ")) { grupo = l; continue; }
    total++;
    if (["ATRASADAS", "HOJE", "PRÓXIMOS 7 DIAS"].includes(grupo)) perto.push(`- ${grupo === "ATRASADAS" ? "ATRASADA " : ""}${limpar(l)}`);
  }
  const mostrar = perto.slice(0, MAXIMO_DE_TAREFAS);
  const outras = total - mostrar.length;
  return [`Tarefas: ${total} ${total === 1 ? "aberta" : "abertas"}.`, ...mostrar, outras && mostrar.length ? `- e mais ${outras}, em listar_tarefas` : ""].filter(Boolean).join("\n");
}

export class Dia {
  private rodar: typeof rodarScript;
  private lida?: { eventos: Evento[]; em: number; aviso: string };
  private falha = "ainda não foi lida";
  private proxima = 0;
  private lendo?: Promise<void>;

  constructor(rodar = rodarScript) { this.rodar = rodar; }

  /** Relê a agenda, se já passou da hora. Conferido pelo relógio do motor. */
  conferir(agora = new Date()): Promise<void> {
    if (this.lendo || agora.getTime() < this.proxima) return this.lendo ?? Promise.resolve();
    this.lendo = this.rodar("agenda/agenda.py", ["semana"]).then((texto) => {
      const linhas = texto.split("\n");
      const avisos = linhas.filter((l) => l.startsWith("Aviso:")); // compromisso que o leitor pulou
      this.lida = { eventos: lerEventos(linhas.filter((l) => !avisos.includes(l)).join("\n"), agora), em: agora.getTime(), aviso: avisos.join("\n") };
      this.proxima = agora.getTime() + RELER;
    }).catch((e: Error) => {
      this.falha = limpar(e.message);
      this.proxima = agora.getTime() + TENTAR;
    }).finally(() => { this.lendo = undefined; });
    return this.lendo;
  }

  private eventos(agora: Date): Evento[] | undefined {
    return this.lida && agora.getTime() - this.lida.em <= VALE ? this.lida.eventos : undefined;
  }

  /** O que vai com a mensagem. Uma falha aparece como falha, nunca como dia livre. */
  async emTexto(agora = new Date()): Promise<string> {
    const tarefas = await this.rodar(TAREFAS, ["listar"]).then(tarefasPerto, (e: Error) => `Tarefas: NÃO FORAM LIDAS (${limpar(e.message)}).`);
    return `${this.agendaEmTexto(agora)}\n${tarefas}`;
  }

  private agendaEmTexto(agora: Date): string {
    const eventos = this.eventos(agora);
    if (!eventos) return `Agenda: NÃO FOI LIDA (${this.falha}). Isso não quer dizer que esteja livre; use ler_agenda.`;
    const amanha = maisDias(agora, 1), depois = maisDias(agora, 2);
    const entre = (a: Date, b: Date) => eventos.filter((e) => e.de >= a && e.de < b);
    const hoje = entre(maisDias(agora, 0), amanha);
    const agoraMesmo = hoje.filter((e) => !e.diaTodo && e.de <= agora && e.ate > agora);
    const proximo = hoje.find((e) => !e.diaTodo && e.de > agora);
    const livres = espacosLivres(hoje, agora).map((l) => `${hora(l.de)}-${hora(l.ate)} (${duracao(l.ate.getTime() - l.de.getTime())})`);
    return [
      `Agenda de hoje, lida às ${hora(new Date(this.lida!.em))}: ${hoje.map(linhaDo).join("; ") || "nenhum compromisso"}.`,
      agoraMesmo.length && `Acontecendo agora: ${agoraMesmo.map((e) => `${e.titulo}, até ${hora(e.ate)}`).join("; ")}.`,
      proximo && `Próximo: ${proximo.titulo}, às ${hora(proximo.de)}, daqui a ${duracao(proximo.de.getTime() - agora.getTime())}.`,
      `Sem compromisso hoje, até as ${FIM_DO_DIA}h: ${livres.join("; ") || "nenhum espaço de meia hora"}.`,
      `Agenda de amanhã: ${entre(amanha, depois).map(linhaDo).join("; ") || "nenhum compromisso"}.`,
      this.lida!.aviso,
    ].filter(Boolean).join("\n");
  }

  /** Compromissos que começam nos próximos 15 minutos. */
  chegando(agora = new Date()): { id: string; texto: string }[] {
    return (this.eventos(agora) ?? [])
      .filter((e) => !e.diaTodo && e.de > agora && e.de.getTime() - agora.getTime() <= ANTES)
      .map((e) => ({ id: `compromisso-${e.de.getTime()}-${e.titulo.slice(0, 40)}`, texto: `Daqui a ${duracao(Math.ceil((e.de.getTime() - agora.getTime()) / MINUTO) * MINUTO)}: ${e.titulo}, às ${hora(e.de)}` }));
  }
}

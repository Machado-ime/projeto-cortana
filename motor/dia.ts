// O DIA, SEMPRE À MÃO: agenda de hoje e de amanhã e tarefas com prazo perto. Vai
// junto com a mensagem, para o Claude saber quanto falta para o próximo compromisso
// sem gastar uma leitura, e permite avisar antes de cada um. As contas de tempo são
// feitas aqui, não pelo modelo.

import { limpar, rodar as rodarScript, TAREFAS } from "./ferramentas.ts";

/** `livre`: está na agenda, mas não ocupa o horário. */
export type Evento = { de: Date; ate: Date; diaTodo: boolean; livre: boolean; titulo: string };
export type Resumo = { lido: boolean; atual?: { titulo: string; ate: number }; proximo?: { titulo: string; de: number } };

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

/** Entende "agenda.py semana --json". Formato estranho é erro, nunca dia livre. */
export function lerEventos(texto: string): Evento[] {
  return (JSON.parse(texto) as { dia: string; inicio: string | null; fim: string | null; titulo: string; lugar: string; livre: boolean }[]).map((e) => {
    const [ano, mes, dia] = e.dia.split("-").map(Number);
    const as = (h: string) => new Date(ano, mes - 1, dia, Number(h.slice(0, 2)), Number(h.slice(3))); // "24:00" é o fim do dia
    const lido = { de: as(e.inicio ?? "00:00"), ate: as(e.fim ?? "24:00"), diaTodo: !e.inicio, livre: e.livre, titulo: limpar(`${e.titulo}${e.lugar && ` [${e.lugar}]`}`) };
    if (isNaN(lido.de.getTime()) || isNaN(lido.ate.getTime()) || !lido.titulo) throw new Error("a agenda veio em um formato que não entendi");
    return lido;
  });
}

/** Os espaços de pelo menos meia hora sem nada que ocupe, de agora até as 23h. */
export function espacosLivres(eventos: Evento[], agora: Date): { de: Date; ate: Date }[] {
  const fim = new Date(maisDias(agora, 0).setHours(FIM_DO_DIA));
  const livres = [];
  let desde = agora;
  for (const e of eventos.filter((x) => !x.livre && x.ate > agora && x.de < fim).sort((a, b) => a.de.getTime() - b.de.getTime())) {
    if (e.de.getTime() - desde.getTime() >= 30 * MINUTO) livres.push({ de: desde, ate: e.de });
    if (e.ate > desde) desde = e.ate;
  }
  if (fim.getTime() - desde.getTime() >= 30 * MINUTO) livres.push({ de: desde, ate: fim });
  return livres;
}

/** Uma linha da agenda, para o Claude. */
export const linhaDo = (e: Evento) => `${e.diaTodo ? "dia todo" : e.de < e.ate ? `${hora(e.de)}-${e.ate.getHours() + e.ate.getMinutes() ? hora(e.ate) : "24:00"}` : hora(e.de)} ${e.titulo}${e.livre === e.diaTodo ? "" : e.livre ? " (livre)" : " (ocupado)"}`;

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

  /** Relê a agenda, se já passou da hora ou se foi perguntada agora. Conferido pelo relógio do motor. */
  conferir(agora = new Date(), perguntada = false): Promise<void> {
    if (this.lendo || (!perguntada && agora.getTime() < this.proxima)) return this.lendo ?? Promise.resolve();
    this.lendo = this.rodar("agenda/agenda.py", ["semana", "--json"]).then((texto) => {
      const linhas = texto.split("\n");
      const avisos = linhas.filter((l) => l.startsWith("Aviso:")); // compromisso que o leitor pulou
      this.lida = { eventos: lerEventos(linhas.filter((l) => !avisos.includes(l)).join("\n")), em: agora.getTime(), aviso: avisos.join("\n") };
      this.proxima = agora.getTime() + RELER;
    }).catch((e: Error) => {
      this.falha = limpar(e.message);
      this.proxima = agora.getTime() + TENTAR;
    }).finally(() => { this.lendo = undefined; });
    return this.lendo;
  }

  eventos(agora: Date): Evento[] | undefined {
    return this.lida && agora.getTime() - this.lida.em <= VALE ? this.lida.eventos : undefined;
  }

  /** De quando é a agenda, ou por que ela não aparece. */
  leitura(agora = new Date()): { em: number; aviso?: string } | { falha: string } {
    return this.eventos(agora) ? { em: this.lida!.em, ...(this.lida!.aviso && { aviso: this.lida!.aviso }) } : { falha: /agenda/i.test(this.falha) ? this.falha : `A agenda não foi lida: ${this.falha}` };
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
    const livres = espacosLivres(hoje, agora).map((l) => `${l.de > agora ? `${hora(l.de)}-` : "de agora até "}${hora(l.ate)} (${duracao(l.ate.getTime() - l.de.getTime())})`);
    return [
      `Agenda de hoje, lida às ${hora(new Date(this.lida!.em))}: ${hoje.map(linhaDo).join("; ") || "nenhum compromisso"}.`,
      agoraMesmo.length && `Acontecendo agora: ${agoraMesmo.map((e) => `${e.titulo}, até ${hora(e.ate)}`).join("; ")}.`,
      proximo && `Próximo: ${proximo.titulo}, às ${hora(proximo.de)}, daqui a ${duracao(proximo.de.getTime() - agora.getTime())}.`,
      `Sem compromisso hoje, até as ${FIM_DO_DIA}h: ${livres.join("; ") || "nenhum espaço de meia hora"}.`,
      `Agenda de amanhã: ${entre(amanha, depois).map(linhaDo).join("; ") || "nenhum compromisso"}.`,
      this.lida!.aviso,
    ].filter(Boolean).join("\n");
  }

  /** A linha da tela: o que acontece agora e o próximo dos 7 dias, com o plano aprovado de hoje. Sem leitura, diz que não leu. */
  resumo(agora = new Date(), plano: Pick<Evento, "titulo" | "de" | "ate">[] = []): Resumo {
    const lidos = this.eventos(agora)?.filter((e) => !e.diaTodo);
    if (!lidos) return { lido: false };
    const eventos = [...lidos, ...plano].sort((a, b) => a.de.getTime() - b.de.getTime()); // na mesma hora, o compromisso vem antes
    const atual = eventos.find((e) => e.de <= agora && e.ate > agora), proximo = eventos.find((e) => e.de > agora);
    return { lido: true, ...(atual && { atual: { titulo: atual.titulo, ate: atual.ate.getTime() } }), ...(proximo && { proximo: { titulo: proximo.titulo, de: proximo.de.getTime() } }) };
  }

  /** Compromissos que começam nos próximos 15 minutos. */
  chegando(agora = new Date()): { id: string; texto: string; ate: number }[] {
    return (this.eventos(agora) ?? [])
      .filter((e) => !e.diaTodo && e.de > agora && e.de.getTime() - agora.getTime() <= ANTES)
      .map((e) => ({ id: `compromisso-${e.de.getTime()}-${e.titulo.slice(0, 40)}`, ate: e.ate.getTime(), texto: `Daqui a ${duracao(Math.ceil((e.de.getTime() - agora.getTime()) / MINUTO) * MINUTO)}: ${e.titulo}, às ${hora(e.de)}` }));
  }
}

// AS MEDIDAS QUE CHEGAM DO TELEFONE: guarda em um arquivo só, na pasta de dados, e as soma por dia para o painel.
// O caminho é relógio, Zepp, Health Connect, app Life Dashboard e esta porta. O formato é o dele (docs/webhook.md).
// Só entra o que o painel mostra. Nada daqui vai para o Claude.

import { closeSync, existsSync, openSync, rmSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { dormido, type DiaDeSaude, type Fase, type Medida, type Sono, type Trecho } from "../frontend/src/motor/saude.ts";
import { chave, maisDias } from "../frontend/src/motor/tarefas.ts";
import { limpar } from "./ferramentas.ts";
import type { FonteDeSaude } from "./saude.ts";

const DIA = 86_400_000, GUARDAR = 400 * DIA;
/** Medidas de um momento só: o campo do valor e o que é possível. Fora disso é erro do aparelho, e zero costuma ser "não medi". */
const MOMENTOS: Record<string, [campo: string, de: number, ate: number]> = {
  heart_rate: ["bpm", 20, 260], resting_heart_rate: ["bpm", 20, 200], heart_rate_variability: ["heart_rate_variability_millis", 1, 400],
  oxygen_saturation: ["percentage", 50, 100], respiratory_rate: ["rate", 3, 80], blood_pressure: ["systolic", 50, 280], weight: ["kilograms", 20, 400],
};
const PASSOS = 200_000, CALORIAS = 20_000, FASES = 2_000, CODIGO = 200; // o máximo de cada um: por dia, por treino, por noite e em letras
const DORMINDO: Record<string, Fase> = { light: "leve", deep: "profundo", rem: "rem", sleeping: "leve" };
const TREINOS: Record<string, string> = {
  running: "Corrida", running_treadmill: "Corrida na esteira", walking: "Caminhada", hiking: "Trilha", biking: "Bicicleta", biking_stationary: "Bicicleta parada",
  swimming_pool: "Natação", swimming_open_water: "Natação no mar", strength_training: "Musculação", weightlifting: "Musculação", calisthenics: "Calistenia", stretching: "Alongamento",
  high_intensity_interval_training: "Treino intervalado", elliptical: "Elíptico", rowing: "Remo", rowing_machine: "Remo na máquina", stair_climbing: "Escada", stair_climbing_machine: "Escada na máquina",
  soccer: "Futebol", basketball: "Basquete", volleyball: "Vôlei", handball: "Handebol", tennis: "Tênis", table_tennis: "Tênis de mesa", badminton: "Badminton",
  boxing: "Boxe", martial_arts: "Luta", dancing: "Dança", yoga: "Ioga", pilates: "Pilates", gymnastics: "Ginástica", surfing: "Surfe", skating: "Patins", rock_climbing: "Escalada",
};

type Linha = { tipo: string; id: string; de: number; ate: number; valor: number; extra: string | null };
type Solto = Record<string, unknown>;
const objeto = (x: unknown): Solto | undefined => (x && typeof x === "object" && !Array.isArray(x) ? x as Solto : undefined);
const objetos = (x: unknown) => (Array.isArray(x) ? x.flatMap((i) => objeto(i) ?? []) : []);
const momento = (x: unknown) => (typeof x === "string" ? Date.parse(x) : NaN);
const numero = (x: unknown) => (typeof x === "number" ? x : NaN);
/** Só o que está na lista: "constructor" e outras palavras do JavaScript existem em todo objeto. */
const achar = <T>(lista: Record<string, T>, nome: unknown): T | undefined => (typeof nome === "string" && Object.hasOwn(lista, nome) ? lista[nome] : undefined);
const relogio = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const media = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

function lerRegistro(tipo: string, r: Solto): Omit<Linha, "id"> | undefined {
  if (tipo === "sleep") {
    const ate = momento(r.session_end_time), de = ate - numero(r.duration_seconds) * 1000;
    const fases = objetos(r.stages).slice(0, FASES).map((f) => [achar(DORMINDO, f.stage) && f.stage, momento(f.start_time), momento(f.end_time)] as const).filter(([, i, f]) => f > i);
    return ate > de && ate - de <= DIA ? { tipo, de, ate, valor: 0, extra: JSON.stringify(fases) } : undefined;
  }
  if (tipo === "exercise") {
    const de = momento(r.start_time), ate = momento(r.end_time), kcal = numero(r.kcal);
    return ate > de && ate - de <= 2 * DIA ? { tipo, de, ate, valor: kcal > 0 && kcal <= CALORIAS ? kcal : 0, extra: achar(TREINOS, r.name) ?? (limpar(String(r.title ?? "")).slice(0, 40) || "Treino") } : undefined;
  }
  const [campo, menor, maior] = MOMENTOS[tipo], de = momento(r.time), valor = numero(r[campo]);
  if (!(de > 0) || !(valor >= menor && valor <= maior)) return undefined;
  const minima = numero(r.diastolic);
  return { tipo, de, ate: de, valor, extra: tipo === "blood_pressure" && minima > 20 && minima < valor ? String(minima) : null };
}

/** Os trechos da noite, em seguida e sem buracos: o que o relógio não soube dizer conta como acordado. Sem fases de verdade, não há o que desenhar. */
function montarNoite(de: number, ate: number, fases: [string | null, number, number][]): { sono?: Sono; minutos: number } {
  const trechos: Trecho[] = [], minuto = (ms: number) => Math.round((ms - de) / 60_000);
  let ate_aqui = de;
  const por = (fase: Fase, fim: number) => {
    const minutos = minuto(fim) - minuto(ate_aqui), ultimo = trechos.at(-1);
    ate_aqui = fim;
    if (minutos <= 0) return;
    if (ultimo?.fase === fase) ultimo.minutos += minutos; else trechos.push({ fase, minutos });
  };
  for (const [nome, i, f] of fases.toSorted((a, b) => a[1] - b[1])) {
    const fim = Math.min(f, ate);
    if (fim <= ate_aqui) continue; // já contado por outro trecho
    if (i > ate_aqui) por("acordado", i);
    por(achar(DORMINDO, nome) ?? "acordado", fim);
  }
  if (!trechos.length) return { minutos: minuto(ate) };
  if (ate > ate_aqui) por("acordado", ate);
  const sono = { de: relogio(de), trechos };
  return fases.some(([n]) => n === "light" || n === "deep" || n === "rem") ? { sono, minutos: dormido(sono) } : { minutos: dormido(sono) };
}

export class Recebidos implements FonteDeSaude {
  readonly nome = "seu relógio, pelo Health Connect";
  readonly exemplo = false;
  private arquivo: string;
  private banco?: DatabaseSync;
  private tem = false;

  constructor(arquivo: string) { this.arquivo = arquivo; }

  private abrir(): DatabaseSync {
    if (this.banco) return this.banco;
    closeSync(openSync(this.arquivo, "a", 0o600)); // o SQLite criaria o arquivo aberto a todos
    const b = new DatabaseSync(this.arquivo);
    try {
      b.exec(`create table if not exists medidas (tipo text, id text, de integer, ate integer, valor real, extra text, vez integer, primary key (tipo, id)) without rowid;
        create index if not exists por_hora on medidas (tipo, de);
        create table if not exists passos (data text primary key, total integer, vez integer) without rowid;
        create table if not exists apagadas (tipo text, id text, em integer, vez integer, primary key (tipo, id)) without rowid;
        create table if not exists chegada (um integer primary key check (um = 1), em integer);`);
    } catch (e) { b.close(); throw e; }
    return (this.banco = b);
  }

  /** Já chegou alguma medida? Um arquivo que não abre conta como sim: a tela mostra a falha, e não números inventados. */
  temDados(): boolean {
    if (this.tem || !existsSync(this.arquivo)) return this.tem;
    try { return (this.tem = !!this.abrir().prepare("select 1 from chegada").get()); } catch { return true; }
  }

  /** Quando o telefone mandou alguma coisa pela última vez. */
  get recebido(): number | undefined {
    if (!existsSync(this.arquivo)) return undefined;
    try { return this.abrir().prepare("select em from chegada").get()?.em as number | undefined; } catch { return undefined; }
  }

  /** Guarda um envio inteiro ou nada. O mesmo registro pode chegar várias vezes, e um envio atrasado não desfaz um mais novo. Devolve quantos números aproveitou. */
  receber(envio: Solto, agora = Date.now()): number {
    const b = this.abrir(), vez = Number.isSafeInteger(envio.sequence) ? envio.sequence as number : 0, antigo = agora - GUARDAR, amanha = chave(new Date(agora + DIA)); // amanhã, porque o telefone pode estar em outro fuso
    const saiu = b.prepare("select 1 from apagadas where tipo = ? and id = ? and vez > ?");
    const por = b.prepare(`insert into medidas values (?, ?, ?, ?, ?, ?, ?) on conflict do update set de = excluded.de, ate = excluded.ate, valor = excluded.valor, extra = excluded.extra, vez = excluded.vez where excluded.vez >= vez`);
    const total = b.prepare("insert into passos values (?, ?, ?) on conflict do update set total = excluded.total, vez = excluded.vez where excluded.vez >= vez");
    const executar = (sql: string, ...v: SQLInputValue[]) => b.prepare(sql).run(...v);
    let quantos = 0;
    b.exec("begin immediate");
    try {
      // "<registro>#<momento>": um registro de batimentos traz várias medidas. "$" é o caractere depois de "#".
      for (const { type, uuid } of objetos(envio.deleted_records)) {
        if (typeof type !== "string" || typeof uuid !== "string" || !uuid || uuid.length > CODIGO || !(achar(MOMENTOS, type) || type === "sleep" || type === "exercise")) continue;
        executar("delete from medidas where tipo = ? and vez <= ? and (id = ? or (id >= ? and id < ?))", type, vez, uuid, `${uuid}#`, `${uuid}$`);
        executar("insert into apagadas values (?, ?, ?, ?) on conflict do update set em = excluded.em, vez = max(vez, excluded.vez)", type, uuid, agora, vez);
      }
      for (const tipo of [...Object.keys(MOMENTOS), "sleep", "exercise"]) for (const r of objetos(envio[tipo])) {
        const id = r.uuid, l = lerRegistro(tipo, r);
        if (!l || typeof id !== "string" || !id || id.length > CODIGO || l.ate < antigo || l.de > agora + DIA || saiu.get(tipo, id.split("#")[0], vez)) continue;
        por.run(tipo, id, l.de, l.ate, l.valor, l.extra, vez);
        quantos++;
      }
      for (const { date, steps } of objetos(envio.daily_totals)) {
        if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < chave(new Date(antigo)) || date > amanha || !Number.isInteger(steps) || (steps as number) < 0 || (steps as number) > PASSOS) continue;
        total.run(date, steps as number, vez);
        quantos++;
      }
      for (const t of ["medidas", "apagadas"]) executar(`delete from ${t} where ${t === "medidas" ? "ate" : "em"} < ?`, antigo);
      executar("delete from passos where data < ?", chave(new Date(antigo)));
      // Um envio sem nada que sirva não tira os números de exemplo da tela.
      if (quantos || this.temDados()) executar("insert into chegada values (1, ?) on conflict do update set em = excluded.em", agora);
      b.exec("commit");
    } catch (e) { b.exec("rollback"); throw e; }
    return quantos;
  }

  /** Outro telefone conta os envios desde o começo: sem isto, os dele pareceriam antigos. */
  recomecar(): void {
    if (existsSync(this.arquivo)) this.abrir().exec("update medidas set vez = 0; update passos set vez = 0; delete from apagadas;");
  }

  apagar(): void {
    this.banco?.close();
    this.banco = undefined;
    this.tem = false;
    for (const fim of ["", "-journal"]) rmSync(`${this.arquivo}${fim}`, { force: true });
  }

  desligar(): void { this.banco?.close(); this.banco = undefined; }

  async ler(quantos: number, agora: Date): Promise<DiaDeSaude[]> {
    const b = this.abrir(), hoje = chave(agora), primeiro = maisDias(hoje, 1 - quantos), inicio = new Date(`${primeiro}T00:00`).getTime();
    const dias = new Map<string, DiaDeSaude>(Array.from({ length: quantos }, (_, i) => { const data = maisDias(primeiro, i); return [data, { data, valores: {}, batimentos: [], treinos: [] }]; }));
    const linhas = (tipo: string) => b.prepare("select * from medidas where tipo = ? and ate >= ? and de <= ? order by ate").all(tipo, inicio, agora.getTime()) as unknown as Linha[];
    const doDia = (ms: number) => dias.get(chave(new Date(ms)));

    // A noite é do dia em que ele acordou. Com cochilo ou outro app repetindo a noite, vale a mais longa.
    const noites = new Map<string, { de: number; ate: number; minutos: number }>();
    for (const l of linhas("sleep")) {
      const dia = doDia(l.ate);
      if (!dia) continue;
      const { sono, minutos } = montarNoite(l.de, l.ate, JSON.parse(l.extra!));
      if (minutos <= (noites.get(dia.data)?.minutos ?? 0)) continue;
      noites.set(dia.data, { de: l.de, ate: l.ate, minutos });
      dia.valores.sono = minutos;
      dia.sono = sono;
    }
    // Média da noite; sem nenhuma medida dormindo, a do dia.
    for (const [tipo, medida] of [["heart_rate_variability", "variabilidade"], ["oxygen_saturation", "oxigenio"], ["respiratory_rate", "respiracao"]] as [string, Medida][]) {
      const todas = linhas(tipo), noDia = Map.groupBy(todas, (l) => chave(new Date(l.de)));
      for (const dia of dias.values()) {
        const n = noites.get(dia.data), dormindo = n ? todas.filter((l) => l.de >= n.de && l.de <= n.ate) : [], v = dormindo.length ? dormindo : noDia.get(dia.data);
        if (v) dia.valores[medida] = media(v.map((l) => l.valor));
      }
    }
    // Em ordem: fica a última do dia.
    for (const l of linhas("resting_heart_rate")) { const d = doDia(l.de); if (d) d.valores.repouso = l.valor; }
    for (const l of linhas("weight")) { const d = doDia(l.de); if (d) d.valores.peso = l.valor; }
    for (const l of linhas("blood_pressure")) { const d = doDia(l.de); if (d) { d.valores.pressao = l.valor; d.minima = l.extra ? Number(l.extra) : undefined; } }
    for (const p of b.prepare("select data, total from passos where data >= ?").all(primeiro)) { const d = dias.get(String(p.data)); if (d) d.valores.passos = Number(p.total); }
    // Primeiro por quarto de hora: são dezenas de milhares de batimentos, e achar o dia e a hora de cada um travaria o motor.
    const horas = b.prepare(`select strftime('%Y-%m-%d', q * 900, 'unixepoch', 'localtime') as data, cast(strftime('%H', q * 900, 'unixepoch', 'localtime') as integer) as hora, min(menor) as menor, max(maior) as maior
      from (select de / 900000 as q, min(valor) as menor, max(valor) as maior from medidas where tipo = 'heart_rate' and de >= ? and de <= ? group by 1) group by 1, 2 order by 1, 2`).all(inicio, agora.getTime()) as { data: string; hora: number; menor: number; maior: number }[];
    for (const { data, hora, menor, maior } of horas) dias.get(data)?.batimentos.push({ hora, menor, maior });
    const batendo = b.prepare("select avg(valor) as media from medidas where tipo = 'heart_rate' and de between ? and ?");
    for (const l of linhas("exercise").toSorted((a, c) => a.de - c.de)) {
      const m = batendo.get(l.de, l.ate)?.media as number | null;
      doDia(l.de)?.treinos.push({ nome: l.extra!, de: relogio(l.de), minutos: Math.max(1, Math.round((l.ate - l.de) / 60_000)), ...(l.valor && { kcal: Math.round(l.valor) }), ...(m && { media: Math.round(m) }) });
    }
    return [...dias.values()];
  }
}

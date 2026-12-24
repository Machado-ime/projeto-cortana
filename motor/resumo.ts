// OS HORÁRIOS DOS RESUMOS. Manhã: de segunda a sexta, a partir das 6h15. Semana:
// domingo, a partir das 19h. Cada um sai uma vez. Se o computador ligar mais tarde,
// ainda saem até as 12h (o da semana, até as 12h de segunda); depois disso, não.

import { readFileSync, writeFileSync } from "node:fs";
import { arrumar } from "./instantaneas.ts";

const TENTATIVAS = 3;
const INTERVALO = 10 * 60_000;
type Marca = { dia: string; tentativas: number; feito: boolean; ultima: number };

/** Diz a qual resumo este horário pertence, ou undefined fora da hora. */
type Janela = (agora: Date) => string | undefined;
const emMinutos = (d: Date) => d.getHours() * 60 + d.getMinutes();
const dia = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

export const MANHA: Janela = (agora) => {
  const util = agora.getDay() % 6 !== 0;
  return util && emMinutos(agora) >= 6 * 60 + 15 && emMinutos(agora) < 12 * 60 ? dia(agora) : undefined;
};

/** Na segunda, ainda vale o do domingo: a data é sempre a do domingo. */
export const SEMANA: Janela = (agora) => {
  if (agora.getDay() === 0 && emMinutos(agora) >= 19 * 60) return dia(agora);
  if (agora.getDay() === 1 && emMinutos(agora) < 12 * 60) return dia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1));
  return undefined;
};

/** O texto de "resumo.py semana" com títulos e listas, para ler na tela. */
export function arrumarSemana(saida: string): string {
  return arrumar(saida).replace(/^RESUMO DA SEMANA: (.*)$/m, "## Resumo da semana: $1").replace(/^== (.)(.*) ==$/gm, (_, a: string, resto: string) => `### ${a}${resto.toLowerCase()}`);
}
/** Alguma parte não foi lida? */
export const temFalha = (saida: string) => /^FALHOU, /m.test(saida);

export class Despertador {
  private arquivo: string;
  private janela: Janela;
  constructor(arquivo: string, janela = MANHA) { this.arquivo = arquivo; this.janela = janela; }

  private ler(): Marca | undefined {
    try { return JSON.parse(readFileSync(this.arquivo, "utf-8")); } catch { return undefined; }
  }

  /** Está na hora? Conferido a cada meio minuto. */
  deve(agora: Date): boolean {
    const vez = this.janela(agora);
    if (!vez) return false;
    const m = this.ler();
    if (m?.dia !== vez) return true;
    return !m.feito && m.tentativas < TENTATIVAS && agora.getTime() - m.ultima >= INTERVALO;
  }

  /** Depois de `comecou`: esta tentativa é a última que cabe? */
  ultimaChance(agora: Date): boolean {
    return (this.ler()?.tentativas ?? 0) >= TENTATIVAS || !this.janela(new Date(agora.getTime() + INTERVALO + 60_000));
  }

  /** Marca antes de começar: se o motor cair no meio, não repete sem parar. */
  comecou(agora: Date): string {
    const m = this.ler();
    const vez = this.janela(agora) ?? dia(agora);
    const tentativas = m?.dia === vez ? m.tentativas + 1 : 1;
    writeFileSync(this.arquivo, JSON.stringify({ dia: vez, tentativas, feito: false, ultima: agora.getTime() }), { mode: 0o600 });
    return vez;
  }
  terminou(): void {
    const m = this.ler();
    if (m) writeFileSync(this.arquivo, JSON.stringify({ ...m, feito: true }), { mode: 0o600 });
  }
}

// O RESUMO DA MANHÃ: de segunda a sexta, a partir das 6h15, uma vez por dia. Se
// o computador ligar mais tarde, ele ainda sai até as 12h; depois disso, não.

import { readFileSync, writeFileSync } from "node:fs";

const TENTATIVAS = 3;
type Marca = { dia: string; tentativas: number; feito: boolean; ultima: number };

export class Despertador {
  private arquivo: string;
  constructor(arquivo: string) { this.arquivo = arquivo; }

  private ler(): Marca | undefined {
    try { return JSON.parse(readFileSync(this.arquivo, "utf-8")); } catch { return undefined; }
  }
  private hoje = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

  /** Está na hora? Conferido a cada meio minuto. */
  deve(agora: Date): boolean {
    const minutos = agora.getHours() * 60 + agora.getMinutes();
    if (agora.getDay() % 6 === 0 || minutos < 6 * 60 + 15 || minutos >= 12 * 60) return false;
    const m = this.ler();
    if (m?.dia !== this.hoje(agora)) return true;
    return !m.feito && m.tentativas < TENTATIVAS && agora.getTime() - m.ultima >= 10 * 60_000;
  }

  /** Marca antes de começar: se o motor cair no meio, não repete sem parar. */
  comecou(agora: Date): void {
    const m = this.ler();
    const tentativas = m?.dia === this.hoje(agora) ? m.tentativas + 1 : 1;
    writeFileSync(this.arquivo, JSON.stringify({ dia: this.hoje(agora), tentativas, feito: false, ultima: agora.getTime() }), { mode: 0o600 });
  }
  terminou(): void {
    const m = this.ler();
    if (m) writeFileSync(this.arquivo, JSON.stringify({ ...m, feito: true }), { mode: 0o600 });
  }
}

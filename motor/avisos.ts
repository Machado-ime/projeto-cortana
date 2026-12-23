// OS AVISOS: lembretes que chegaram e vencimentos próximos. Não usa IA.
// Primeiro guarda o aviso aqui, com um identificador único, e só depois marca no
// script que ele foi dado. Uma queda no meio não perde nem repete o aviso.

import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { CORREIO, temGmail } from "./correio.ts";
import { limpar, rodar as rodarScript, TAREFAS } from "./ferramentas.ts";
import { VENCIMENTOS } from "./lembretes.ts";

export type Aviso = { id: string; tipo: "tarefa" | "vencimento" | "compromisso" | "plano" | "email" | "falha"; numero?: number; texto: string; hora: number; lido: boolean };
type Novo = Omit<Aviso, "hora" | "lido">;

const GUARDAR = 200; // os mais antigos saem
const ATRASO = 5 * 60_000; // depois disso, o lembrete aparece como atrasado
const ENTRE_VENCIMENTOS = 10 * 60_000;
const ENTRE_EMAILS = 10 * 60_000;
const SILENCIO_ATE = 6; // vencimentos não saem de madrugada; lembrete tem hora escolhida
const FALHAS = 3; // uma falha solta não vira aviso

/** Os avisos do sino em uma fala só. Quem pede para ouvir é o usuário. */
export function avisosFalados(avisos: Aviso[]): string {
  if (!avisos.length) return "Não tenho nenhum aviso agora.";
  const linhas = avisos.map((a) => a.texto.replace(/\[\d+\]\s*/g, ""));
  return [avisos.length === 1 ? "Tenho um aviso para você." : `Tenho ${avisos.length} avisos para você.`, ...linhas].join("\n");
}

export class Avisos {
  private arquivo: string;
  private aoAvisar: (aviso: Aviso) => void;
  private rodar: typeof rodarScript;
  private lista: Aviso[];
  private ocupado = false;
  private vencimentosEm = -Infinity;
  private emailsEm = -Infinity;
  private falhas = new Map<string, number>();

  constructor(arquivo: string, aoAvisar: (aviso: Aviso) => void, rodar = rodarScript) {
    this.arquivo = arquivo;
    this.aoAvisar = aoAvisar;
    this.rodar = rodar;
    try { this.lista = JSON.parse(readFileSync(arquivo, "utf-8")); } catch { this.lista = []; }
  }

  naoLidos(): Aviso[] {
    return this.lista.filter((a) => !a.lido);
  }

  private gravar(): void {
    this.lista = this.lista.slice(-GUARDAR);
    writeFileSync(`${this.arquivo}.tmp`, JSON.stringify(this.lista), { mode: 0o600 });
    renameSync(`${this.arquivo}.tmp`, this.arquivo);
  }

  /** Quem recebe ignora o repetido pelo id: depois de uma queda, ele volta aqui. */
  private entregar(novo: Novo, agora: Date): void {
    let aviso = this.lista.find((a) => a.id === novo.id);
    if (!aviso) {
      aviso = { ...novo, hora: agora.getTime(), lido: false };
      this.lista.push(aviso);
      this.gravar();
    }
    this.aoAvisar(aviso);
  }

  /** Um aviso de fora daqui, uma vez só por id, mesmo depois de reiniciar. */
  avisar(novo: Novo, agora = new Date()): void {
    if (!this.lista.some((a) => a.id === novo.id)) this.entregar(novo, agora);
  }

  private async fonte(nome: string, agora: Date, ler: () => Promise<void>): Promise<void> {
    try {
      await ler();
      this.falhas.delete(nome);
    } catch (erro) {
      const vezes = (this.falhas.get(nome) ?? 0) + 1;
      this.falhas.set(nome, vezes);
      console.error(`Avisos (${nome}): ${(erro as Error).message}`);
      // Um por dia, para uma falha não parecer que não há nada a avisar.
      if (vezes === FALHAS) this.entregar({ id: `falha-${nome}-${agora.toLocaleDateString("en-CA")}`, tipo: "falha", texto: `Não estou conseguindo conferir os ${nome}: ${limpar((erro as Error).message)}` }, agora);
    }
  }

  /** Conferido pelo relógio do motor. */
  async conferir(agora = new Date()): Promise<void> {
    if (this.ocupado) return;
    this.ocupado = true;
    try {
      await this.fonte("lembretes", agora, async () => {
        for (const v of JSON.parse(await this.rodar(TAREFAS, ["vencidos"])) as { id: string; numero: number; descricao: string; lembrete: string }[]) {
          const marcado = new Date(v.lembrete);
          const quando = marcado.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
          const atrasado = agora.getTime() - marcado.getTime() > ATRASO ? ` (atrasado, era para ${quando})` : "";
          this.entregar({ id: v.id, tipo: "tarefa", numero: v.numero, texto: `Lembrete${atrasado}: [${v.numero}] ${limpar(v.descricao)}` }, agora);
          await this.rodar(TAREFAS, ["avisado", String(v.numero), v.lembrete]);
        }
      });
      if (temGmail() && agora.getTime() - this.emailsEm >= ENTRE_EMAILS) {
        this.emailsEm = agora.getTime();
        await this.fonte("e-mails", agora, async () => {
          const importantes = JSON.parse(await this.rodar(CORREIO, ["avisos"])) as { id: string; de: string; assunto: string }[];
          for (const e of importantes) this.avisar({ id: `email-${e.id}`, tipo: "email", texto: `E-mail de ${limpar(e.de).slice(0, 60)}: ${limpar(e.assunto).slice(0, 140)}` }, agora);
          // Lido no Gmail, sai daqui também.
          const antigos = this.naoLidos().filter((a) => a.tipo === "email" && !importantes.some((e) => a.id === `email-${e.id}`));
          for (const a of antigos) a.lido = true;
          if (antigos.length) this.gravar();
        });
      }
      if (agora.getHours() < SILENCIO_ATE || agora.getTime() - this.vencimentosEm < ENTRE_VENCIMENTOS) return;
      this.vencimentosEm = agora.getTime();
      await this.fonte("vencimentos", agora, async () => {
        for (const v of JSON.parse(await this.rodar(VENCIMENTOS, ["avisos"])) as { id: string; numero: number; chave: string; texto: string }[]) {
          this.entregar({ id: v.id, tipo: "vencimento", numero: v.numero, texto: `Vencimento: ${limpar(v.texto)}` }, agora);
          await this.rodar(VENCIMENTOS, ["avisado", String(v.numero), v.chave]);
        }
      });
    } finally {
      this.ocupado = false;
    }
  }

  /** O clique em um botão do aviso. Devolve false se ele já foi respondido. */
  async responder(id: string, acao: "lido" | "concluir" | "adiar", minutos = 10): Promise<boolean> {
    const aviso = this.lista.find((a) => a.id === id && !a.lido);
    if (!aviso) return false;
    aviso.lido = true; // antes de rodar: um clique duplo não age duas vezes
    try {
      if (acao !== "lido") {
        if (aviso.tipo !== "tarefa") throw new Error("Só lembretes de tarefa podem ser concluídos ou adiados.");
        await this.rodar(TAREFAS, acao === "concluir" ? ["concluir", String(aviso.numero)] : ["adiar", String(aviso.numero), String(minutos)]);
      }
    } catch (erro) {
      aviso.lido = false;
      throw erro;
    }
    this.gravar();
    return true;
  }
}

// A TRANSCRIÇÃO: usa o Parakeet, que é várias vezes mais rápido, e deixa o Whisper
// de reserva para quando ele não está instalado, falha ou falta memória.

import { existsSync } from "node:fs";
import { freemem, homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { limpar, Whisper } from "../frontend/servidor/transcricao.ts";
import { Programa } from "./programa.ts";

const MEMORIA = 2 * 1024 ** 3; // ele ocupa até 1,2 GB; o resto é folga para o computador
const PECAS = ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt", "python/sherpa_onnx"];

type Reserva = Pick<Whisper, "transcrever"> & Partial<Whisper>;
type Rapido = Pick<Programa, "pedir" | "aquecer" | "manter" | "desligar" | "aberto">;

export class Transcricao {
  private readonly rapido: Rapido;
  private readonly reserva: Reserva;
  private readonly instalado: boolean;
  private readonly livre: () => number;

  constructor(raiz = process.env.CORTANA_VOZ || join(homedir(), ".local/share/cortana-voz"), reserva: Reserva = new Whisper(raiz), rapido?: Rapido, livre = freemem) {
    const pasta = join(raiz, "parakeet");
    this.instalado = !!rapido || (process.env.CORTANA_TRANSCRICAO !== "whisper" && PECAS.every((p) => existsSync(join(pasta, p))));
    this.rapido = rapido ?? new Programa(() => ["python3", "-I", fileURLToPath(new URL("../voz/transcrever.py", import.meta.url)), pasta], "A transcrição parou.");
    this.reserva = reserva;
    this.livre = livre;
  }

  private podeRapido(): boolean {
    return this.instalado && (this.rapido.aberto || this.livre() >= MEMORIA);
  }

  /** Deixa pronto o que vai ser usado, enquanto você ainda está falando. */
  async ligar(): Promise<void> {
    if (this.podeRapido()) await this.rapido.aquecer();
    else { await this.reserva.ligar?.(); this.reserva.descansar?.(); }
  }

  async transcrever(wav: Buffer, sinal: AbortSignal): Promise<string> {
    if (this.podeRapido()) {
      const tamanho = Buffer.alloc(4);
      tamanho.writeUInt32BE(wav.length);
      try { return limpar((await this.rapido.pedir(Buffer.concat([tamanho, wav]), sinal)).toString("utf8")); } catch (erro) {
        if (sinal.aborted) throw erro;
        console.warn(`Transcrição rápida: ${(erro as Error).message} Usando o Whisper.`);
      }
    }
    return this.reserva.transcrever(wav, sinal);
  }

  /** Chamado de tempos em tempos enquanto a escuta está ligada. */
  async manter(): Promise<void> { if (this.instalado) await this.rapido.manter(); }

  desligar(): void {
    this.rapido.desligar();
    this.reserva.desligar?.();
  }
}

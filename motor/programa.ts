// Um programa auxiliar que fica aberto enquanto estiver em uso: recebe um pedido
// pela entrada, devolve uma resposta pela saída (4 bytes com o tamanho e os dados)
// e sai da memória depois de um tempo parado. Um pedido por vez.

import { spawn, type ChildProcess } from "node:child_process";
import { freemem } from "node:os";

const DESCANSO = 10 * 60_000;
const PRAZO = 60_000;
const PARA_ABRIR = 2.5 * 1024 ** 3; // memória livre para abrir antes de alguém pedir
const PARA_FICAR = 1.5 * 1024 ** 3; // abaixo disto, quem está parado sai no prazo normal

export class Programa {
  private filho?: ChildProcess;
  private fila: Promise<unknown> = Promise.resolve();
  private descanso?: ReturnType<typeof setTimeout>;
  private readonly comando: () => string[];
  private readonly queda: string;

  /** comando: confere a instalação e devolve o que rodar. queda: o que dizer se ele parar. */
  constructor(comando: () => string[], queda: string) {
    this.comando = comando;
    this.queda = queda;
  }

  get aberto(): boolean { return !!this.filho; }

  pedir(dados: Buffer | string, sinal?: AbortSignal): Promise<Buffer> {
    return this.naVez(async () => {
      if (sinal?.aborted) throw new Error("Cancelado.");
      if (!this.filho) await this.abrir();
      return this.receber(() => this.filho!.stdin!.write(dados));
    });
  }

  /** Abre antes da hora, para o próximo pedido não esperar. */
  aquecer(): Promise<void> {
    return this.naVez(async () => { if (!this.filho) await this.abrir(); });
  }

  /** Com a escuta ligada, continua aberto além do descanso, desde que sobre memória. */
  async manter(livre = freemem()): Promise<void> {
    if (livre >= (this.filho ? PARA_FICAR : PARA_ABRIR)) await this.aquecer();
  }

  desligar(): void {
    clearTimeout(this.descanso);
    this.filho?.kill();
    this.filho = undefined;
  }

  private naVez<T>(fazer: () => Promise<T>): Promise<T> {
    const vez = this.fila.then(async () => {
      clearTimeout(this.descanso);
      try { return await fazer(); } finally {
        this.descanso = setTimeout(() => this.desligar(), DESCANSO);
        this.descanso.unref();
      }
    });
    this.fila = vez.catch(() => {});
    return vez;
  }

  private async abrir(): Promise<void> {
    const [programa, ...argumentos] = this.comando();
    const filho = spawn(programa, argumentos, { stdio: ["pipe", "pipe", "ignore"] });
    this.filho = filho;
    const fim = () => { if (this.filho === filho) this.filho = undefined; };
    filho.once("exit", fim).once("error", fim);
    filho.stdin.on("error", () => {}); // a queda é percebida em receber()
    await this.receber(() => {});
  }

  private receber(pedir: () => void): Promise<Buffer> {
    const filho = this.filho!;
    return new Promise((ok, falha) => {
      let junto = Buffer.alloc(0);
      const soltar = () => { clearTimeout(prazo); filho.stdout!.off("data", chegou); filho.off("exit", caiu).off("error", caiu); };
      const caiu = () => { soltar(); falha(new Error(this.queda)); };
      const chegou = (d: Buffer) => {
        junto = Buffer.concat([junto, d]);
        if (junto.length < 4 || junto.length < 4 + junto.readUInt32BE(0)) return;
        soltar();
        ok(junto.subarray(4));
      };
      const prazo = setTimeout(() => { filho.kill(); caiu(); }, PRAZO);
      filho.stdout!.on("data", chegou);
      filho.on("exit", caiu).on("error", caiu);
      pedir();
    });
  }
}

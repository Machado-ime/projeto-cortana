// O adaptador local de voz: recebe um WAV da página e devolve o texto.
// Só isso. Ele não fala com o Claude, não interpreta o que foi dito e não
// guarda o áudio, que passa apenas pela memória.
//
// Roda dentro do motor (motor/servidor.ts), que também serve a página, então não
// abre outra porta. O whisper-server atende por um arquivo de soquete que só o seu usuário acessa.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { request, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Connect } from "vite";

export const CAMINHO = "/voz/transcrever";
export const TAXA = 16_000;
export const MAXIMO_SEGUNDOS = 120;
const MAXIMO_BYTES = 44 + MAXIMO_SEGUNDOS * TAXA * 2 + 4_096;
const PRAZO = 180_000;
const DESCANSO = 10 * 60_000; // sem uso por este tempo, o modelo sai da memória

// Palavras que o Whisper costuma errar por aqui. Na medição, a dica reduziu os erros
// em comandos e não criou texto no silêncio (voz/FASE_B.md).
const VOCABULARIO = "Cortana, agenda, tarefas, compromissos, GitHub, Python, TypeScript.";

class Falha extends Error {
  readonly codigo: number;
  constructor(codigo: number, mensagem: string) { super(mensagem); this.codigo = codigo; }
}

/** Aceita só o formato que a página grava: WAV, PCM de 16 bits, mono, 16 kHz. Devolve a duração em segundos. */
export function conferirWav(b: Buffer): number {
  const ruim = new Falha(415, "O áudio não está no formato esperado.");
  if (b.length < 44 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 16) !== "WAVEfmt ") throw ruim;
  if (b.readUInt32LE(16) !== 16 || b.readUInt16LE(20) !== 1 || b.readUInt16LE(22) !== 1 || b.readUInt32LE(24) !== TAXA || b.readUInt16LE(34) !== 16) throw ruim;
  if (b.toString("latin1", 36, 40) !== "data" || b.readUInt32LE(40) !== b.length - 44) throw ruim;
  const segundos = (b.length - 44) / 2 / TAXA;
  if (segundos > MAXIMO_SEGUNDOS + 1) throw new Falha(413, "A gravação passou do limite de 2 minutos.");
  return segundos;
}

/** O Whisper descreve sons entre colchetes ou parênteses. Isso não é fala. */
export function limpar(texto: string): string {
  return texto.replace(/\[[^\]]*\]|\([^)]*\)|[♪♫]/g, " ").replace(/\s+/g, " ").trim().replace(/^[\s.,!?…-]+$/, "");
}

/** Só a própria página pode pedir: outro site aberto no navegador é recusado. */
export function pedidoDaPagina(h: IncomingMessage["headers"], porta: number): boolean {
  const donos = [`localhost:${porta}`, `127.0.0.1:${porta}`];
  return donos.includes(h.host ?? "") && h.origin === `http://${h.host}` && h["content-type"] === "audio/wav";
}

export class Whisper {
  private filho?: ChildProcess;
  private pronto?: Promise<void>;
  private fila: Promise<unknown> = Promise.resolve();
  private pasta = "";
  private descanso?: ReturnType<typeof setTimeout>;

  private readonly raiz: string;

  constructor(raiz = process.env.CORTANA_VOZ || join(homedir(), ".local/share/cortana-voz")) { this.raiz = raiz; }

  ligar(): Promise<void> {
    clearTimeout(this.descanso);
    return (this.pronto ??= this.abrir().catch((erro) => { this.desligar(); throw erro; }));
  }

  /** Libera a memória se ninguém falar por um tempo. A próxima fala reabre o modelo. */
  descansar(): void {
    clearTimeout(this.descanso);
    this.descanso = setTimeout(() => this.desligar(), DESCANSO);
    this.descanso.unref();
  }

  desligar(): void {
    clearTimeout(this.descanso);
    this.filho?.kill();
    this.filho = undefined;
    this.pronto = undefined;
    if (this.pasta) rmSync(this.pasta, { recursive: true, force: true });
    this.pasta = "";
  }

  /** Uma transcrição por vez. Quem desistiu enquanto esperava é pulado. */
  transcrever(wav: Buffer, sinal: AbortSignal): Promise<string> {
    const vez = this.fila.then(async () => {
      if (sinal.aborted) throw new Falha(499, "Cancelado.");
      await this.ligar();
      try { return limpar(await this.pedir(wav)); } finally { this.descansar(); }
    });
    this.fila = vez.catch(() => {});
    return vez;
  }

  private async abrir(): Promise<void> {
    const programa = join(this.raiz, "whisper.cpp/build/bin/whisper-server");
    const modelo = join(this.raiz, "modelos/ggml-small-q8_0.bin");
    const detector = join(this.raiz, "modelos/ggml-silero-v6.2.0.bin");
    if (![programa, modelo, detector].every((p) => existsSync(p))) throw new Falha(503, "A transcrição não está instalada. Rode voz/instalar.sh.");
    this.pasta = mkdtempSync(join(tmpdir(), "cortana-voz-")); // só o seu usuário entra
    const filho = spawn(programa, ["-m", modelo, "-l", "pt", "-t", "6", "-nt", "--prompt", VOCABULARIO, "--vad", "-vm", detector, "--host", join(this.pasta, "w.sock")], { cwd: this.pasta, stdio: "ignore" });
    this.filho = filho;
    let caiu = false;
    const fim = () => { caiu = true; if (this.filho === filho) this.desligar(); };
    filho.once("exit", fim).once("error", fim);
    for (let i = 0; i < 300; i++) {
      if (caiu) throw new Falha(503, "O programa de transcrição não abriu.");
      if (await this.falar("GET", "/").then(() => true, () => false)) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Falha(503, "O programa de transcrição demorou demais para abrir.");
  }

  private async pedir(wav: Buffer): Promise<string> {
    // O modelo sempre examina 30 s, mesmo em uma frase curta. Reduzir a janela ao tamanho
    // do áudio corta o tempo quase pela metade; menos que 768 começa a errar (voz/FASE_E.md).
    const janela = Math.min(1500, Math.max(768, Math.ceil((wav.length - 44) / 2 / TAXA) * 50 + 128));
    const marca = `cortana${crypto.randomUUID()}`;
    const corpo = Buffer.concat([
      Buffer.from(`--${marca}\r\nContent-Disposition: form-data; name="response_format"\r\n\r\njson\r\n--${marca}\r\nContent-Disposition: form-data; name="audio_ctx"\r\n\r\n${janela}\r\n--${marca}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n`),
      wav, Buffer.from(`\r\n--${marca}--\r\n`),
    ]);
    const bruto = await this.falar("POST", "/inference", corpo, `multipart/form-data; boundary=${marca}`)
      .catch(() => { throw new Falha(502, "A transcrição falhou. Tente de novo."); });
    const texto = (JSON.parse(bruto) as { text?: unknown }).text;
    if (typeof texto !== "string") throw new Falha(502, "A transcrição falhou. Tente de novo.");
    return texto;
  }

  private falar(method: string, path: string, corpo?: Buffer, tipo?: string): Promise<string> {
    return new Promise((ok, erro) => {
      const r = request({ socketPath: join(this.pasta, "w.sock"), method, path, timeout: PRAZO, headers: corpo ? { "Content-Type": tipo, "Content-Length": corpo.length } : {} }, (res) => {
        const partes: Buffer[] = [];
        res.on("data", (p: Buffer) => partes.push(p)).on("error", erro).on("end", () => ok(Buffer.concat(partes).toString("utf8")));
      });
      r.on("timeout", () => r.destroy(new Error("prazo"))).on("error", erro).end(corpo);
    });
  }
}

async function ler(req: IncomingMessage): Promise<Buffer> {
  const partes: Buffer[] = [];
  let total = 0;
  for await (const p of req as AsyncIterable<Buffer>) {
    total += p.length;
    if (total > MAXIMO_BYTES) throw new Falha(413, "A gravação passou do limite de 2 minutos.");
    partes.push(p);
  }
  return Buffer.concat(partes);
}

/** O motor atende também de fora e confere a origem antes; ele passa a própria regra. */
export function atender(whisper: Pick<Whisper, "transcrever">, daPagina: (h: IncomingMessage["headers"], porta: number) => boolean = pedidoDaPagina): Connect.NextHandleFunction {
  return (req, res: ServerResponse, seguir) => {
    if (req.url?.split("?")[0] !== CAMINHO) return seguir();
    const responder = (codigo: number, dados: object) => {
      if (res.destroyed) return;
      res.writeHead(codigo, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...(codigo === 413 && { Connection: "close" }) });
      res.end(JSON.stringify(dados));
    };
    if (req.method !== "POST") return responder(405, { erro: "Use POST." });
    if (!daPagina(req.headers, req.socket.localPort ?? 0)) return responder(403, { erro: "Pedido recusado." });
    const desistencia = new AbortController();
    res.on("close", () => desistencia.abort());
    ler(req).then(async (wav) => {
      // Menos de 0,3 s é toque acidental: nem chama o modelo.
      const texto = conferirWav(wav) < 0.3 ? "" : await whisper.transcrever(wav, desistencia.signal);
      responder(200, { texto });
    }).catch((erro) => responder(erro instanceof Falha ? erro.codigo : 500, { erro: erro instanceof Falha ? erro.message : "A transcrição falhou." }));
  };
}

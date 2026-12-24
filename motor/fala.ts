// A FALA: transforma uma resposta já escrita em frases e as frases em áudio.
// Só lê o que está na conversa; não muda o texto nem decide o que dizer.

import { existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { feminino, fracoes, horas, medidas } from "./extenso.ts";
import { Programa } from "./programa.ts";

export type Voz = "faber" | "dora";
const VOZ: Voz = process.env.CORTANA_FALA === "faber" ? "faber" : "dora";
const MINIMO = 20; // frase menor que isto vai junto com a seguinte
const COMECO = 90;
const MAXIMO = 220; // frase maior que isto é dividida, para o áudio não demorar
const LIMITE = 1_500; // uns 2 minutos de fala; o resto fica para ler

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const DIAS: Record<string, string> = { SEG: "segunda", TER: "terça", QUA: "quarta", QUI: "quinta", SEX: "sexta", "SÁB": "sábado", SAB: "sábado", DOM: "domingo" };
const HORA = String.raw`(?:(?:[01]?\d|2[0-3])(?::[0-5]\d|h(?:[0-5]\d)?)|24(?::00|h))`;
const FAIXA = new RegExp(String.raw`(?<![\d:])(${HORA})\s*(?:-|–|—|às)\s*(${HORA})(?!:?\d)`, "g");
// "SEX 26/12", "sex, 26/12", "sex.": sozinha e em minúsculas, "ter" e "sex" podem ser outra coisa.
const DIA = /(?<![\p{L}\d])(seg|ter|qua|qui|sex|s[áa]b|dom)(?:(\.)|(?=,?\s+\d{1,2}\/\d))/giu;
const DIA_SOZINHO = /(?<![\p{L}\d])(SEG|TER|QUA|QUI|SEX|S[ÁA]B|DOM)(?![\p{L}\d])/gu;

/** Tira a formatação e escreve por extenso o que a voz leria mal. */
function falavel(linha: string): string {
  const semFormato = linha
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // de um link, só o nome
    .replace(/https?:\/\/\S+/g, "link na tela")
    .replace(/^\s*(?:#{1,6}|>|[-*+•]|\d+[.)])\s+/, "")
    .replace(/^\s*\[[ xX]\]\s*/, "")
    .replace(/`([^`]*)`/g, "$1").replace(/\*\*|__|~~/g, "").replace(/(^|\s)[*_](\S[^*_]*)[*_](?=\W|$)/g, "$1$2")
    .replace(/\s*\|\s*/g, ", ").replace(/^, |, $/g, "")
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u20e3]/gu, "");
  return medidas(fracoes(semFormato)
    .replace(/R\$\s?(\d[\d.]*)(?:,(\d\d))?(?!\d)/g, (_, r: string, c?: string) => `${r.replaceAll(".", "")} reais${c && c !== "00" ? ` e ${Number(c)} centavos` : ""}`)
    .replace(DIA, (_, d: string) => DIAS[d.toUpperCase()]).replace(DIA_SOZINHO, (_, d: string) => DIAS[d])
    .replace(FAIXA, "das $1 às $2").replace(/\b(?:das|de) (?=das )/gi, "").replace(/às (?:24|00?)(?::00|h)(?!:?\d)/g, "à meia-noite")
    .replace(/\b([01]?\d|2[0-3])(?:h|:)([0-5]\d)(?!\s?min|\d)/g, (_, h: string, m: string) => m === "00" ? horas(Number(h)) : `${feminino(String(Number(h)))} e ${Number(m)}`)
    .replace(/\b([01]?\d|2[0-3])h\b(?!\s?\d+\s?min)/g, (_, h: string) => horas(Number(h)))
    .replace(/(?<![\d,.])(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])(?:\/(\d{4}))?\b(?!\/)/g, (_, d: string, m: string, a?: string) => `${Number(d) === 1 ? "primeiro" : Number(d)} de ${MESES[Number(m) - 1]}${a ? ` de ${a}` : ""}`))
    .replace(/\s+/g, " ").trim();
}

/** Divide uma frase comprida em vírgulas ou espaços. */
function dividir(frase: string): string[] {
  const partes: string[] = [];
  while (frase.length > MAXIMO) {
    const trecho = frase.slice(0, MAXIMO);
    const corte = Math.max(trecho.lastIndexOf(", "), trecho.lastIndexOf("; "), trecho.lastIndexOf(": "));
    const fim = corte > MAXIMO / 3 ? corte + 1 : trecho.lastIndexOf(" ") > 0 ? trecho.lastIndexOf(" ") : MAXIMO;
    partes.push(frase.slice(0, fim).trim());
    frase = frase.slice(fim).trim();
  }
  return frase ? [...partes, frase] : partes;
}

/** A primeira frase longa é partida em uma vírgula: ela começa a falar antes. */
function comecoCurto(frase?: string): string[] {
  if (!frase || frase.length <= COMECO) return frase ? [frase] : [];
  const corte = /^.{25,80}?[,;:](?=\s)/.exec(frase)?.[0];
  return corte ? [corte, frase.slice(corte.length).trim()] : [frase];
}

/** A resposta escrita, na forma de frases para falar. */
export function frases(texto: string): string[] {
  const semCodigo = texto.replace(/\r/g, "").replace(/^\s*```[\s\S]*?(?:^\s*```[^\n]*$|(?![\s\S]))/gm, "\nO código está na tela.\n");
  const soltas: string[] = [];
  for (const linha of semCodigo.split("\n")) {
    if (/^[\s|:*_-]*$/.test(linha)) continue; // linha vazia, traço ou régua de tabela
    const limpa = falavel(linha);
    if (!/[\p{L}\p{N}]/u.test(limpa)) continue;
    const pontuada = /[.!?…:;,]$/.test(limpa) ? limpa : `${limpa}.`;
    soltas.push(...pontuada.split(/(?<=[.!?…])\s+(?=[\p{Lu}\p{N}"“(¿])/u).flatMap(dividir));
  }
  const juntas: string[] = [];
  let espera = "", total = 0;
  for (const f of soltas) {
    espera = espera ? `${espera} ${f}` : f;
    if (espera.length < MINIMO) continue;
    if (juntas.length && total + espera.length > LIMITE) return [...comecoCurto(juntas[0]), ...juntas.slice(1), "O restante está na tela."];
    juntas.push(espera);
    total += espera.length;
    espera = "";
  }
  if (espera) juntas.push(espera);
  return [...comecoCurto(juntas[0]), ...juntas.slice(1)];
}

/** O programa de voz. Uma frase por vez. */
export class Fala {
  private readonly programa: Programa;

  constructor(voz: Voz = VOZ, pasta = join(process.env.CORTANA_VOZ || join(homedir(), ".local/share/cortana-voz"), "fala")) {
    this.programa = new Programa(() => {
      if (!existsSync(join(pasta, voz === "dora" ? "kokoro-v1.0.fp16.onnx" : "pt_BR-faber-medium.onnx"))) throw new Error("A voz não está instalada. Rode voz/instalar.sh.");
      return ["python3", "-I", fileURLToPath(new URL("../voz/falar.py", import.meta.url)), voz, pasta];
    }, "A voz parou. Tente de novo.");
  }

  async sintetizar(frase: string, sinal?: AbortSignal): Promise<Buffer> {
    const wav = await this.programa.pedir(`${JSON.stringify(frase)}\n`, sinal);
    if (!wav.length) throw new Error("Não consegui falar esta frase.");
    return wav;
  }

  /** Abre a voz enquanto você ainda está falando, para a resposta não esperar por ela. */
  aquecer(): void { this.programa.aquecer().catch(() => {}); }

  manter(): void { this.programa.manter().catch(() => {}); }

  desligar(): void { this.programa.desligar(); }
}

/**
 * GET /voz/fala?id=MENSAGEM&n=0 devolve o áudio de uma frase da resposta; o
 * cabeçalho X-Frases diz quantas são. A página só escolhe a mensagem, nunca o texto.
 */
export function atenderFala(fala: Pick<Fala, "sintetizar">, textoDa: (id: string) => string | undefined) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const erro = (codigo: number, mensagem: string) => { if (!res.destroyed) res.writeHead(codigo, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ erro: mensagem })); };
    if (req.method !== "GET" || !["same-origin", undefined].includes(req.headers["sec-fetch-site"] as string | undefined)) return erro(403, "Pedido recusado.");
    const p = new URL(req.url ?? "/", "http://localhost").searchParams;
    const texto = textoDa(p.get("id") ?? "");
    if (texto === undefined) return erro(404, "Resposta não encontrada.");
    const partes = frases(texto), n = Number(p.get("n"));
    if (!partes.length) return void res.writeHead(204).end();
    if (!Number.isInteger(n) || n < 0 || n >= partes.length) return erro(400, "Pedido inválido.");
    const desistencia = new AbortController();
    res.on("close", () => desistencia.abort());
    try {
      const wav = await fala.sintetizar(partes[n], desistencia.signal);
      if (!res.destroyed) res.writeHead(200, { "content-type": "audio/wav", "cache-control": "no-store", "x-frases": partes.length }).end(wav);
    } catch (e) {
      erro(503, (e as Error).message);
    }
  };
}

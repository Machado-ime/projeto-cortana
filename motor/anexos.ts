// OS ANEXOS: um PDF, uma imagem ou um texto que o usuário manda junto com a
// mensagem. O tipo é conferido pelo conteúdo, não pelo nome. A cópia fica só neste
// computador e sai na conversa nova ou depois de 7 dias.

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { limpar } from "./ferramentas.ts";

type Tipo = "application/pdf" | "image/png" | "image/jpeg" | "text/plain";
export type Anexo = { nome: string; tipo: Tipo; arquivo: string };
type Blocos = Exclude<SDKUserMessage["message"]["content"], string>;

export const MAXIMO_BYTES = 10 * 1024 * 1024;
const MAXIMO_IMAGEM = 7 * 1024 * 1024; // a Anthropic aceita 10 MB já em base64
const MAXIMO_TEXTO = 400_000; // caracteres, umas 200 páginas
const GUARDAR = 7 * 86_400_000;

/** Descobre o que o arquivo é de verdade. Para texto, devolve também o conteúdo em UTF-8. */
export function reconhecerArquivo(b: Buffer): { tipo: Tipo; dados: Buffer } {
  if (!b.length) throw new Error("O arquivo está vazio.");
  if (b.length > MAXIMO_BYTES) throw new Error("O arquivo passa de 10 MB.");
  if (b.subarray(0, 1024).includes("%PDF-")) return { tipo: "application/pdf", dados: b };
  const imagem = b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ? "image/png" : b.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) ? "image/jpeg" : undefined;
  if (imagem) {
    if (b.length > MAXIMO_IMAGEM) throw new Error("A imagem passa de 7 MB. Reduza e tente de novo.");
    return { tipo: imagem, dados: b };
  }
  let texto: string;
  try { texto = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { texto = new TextDecoder("windows-1252").decode(b); } // o Bloco de Notas antigo
  // Texto não tem estes caracteres; Word, ZIP e programas têm.
  if (/[\x00-\x08\x0e-\x1a\x1c-\x1f]/.test(texto)) throw new Error("Só consigo ler PDF, PNG, JPG, TXT e MD.");
  if (!texto.trim()) throw new Error("O arquivo está vazio.");
  if (texto.length > MAXIMO_TEXTO) throw new Error("O texto passa de 400 mil caracteres. Mande só a parte que interessa.");
  return { tipo: "text/plain", dados: Buffer.from(texto) };
}

export class Anexos {
  private pasta: string;

  constructor(pasta: string) {
    this.pasta = pasta;
    mkdirSync(pasta, { recursive: true, mode: 0o700 });
  }

  guardar(nome: string, conteudo: Buffer): Anexo {
    const { tipo, dados } = reconhecerArquivo(conteudo);
    const arquivo = randomUUID(); // o nome recebido nunca vira caminho
    writeFileSync(this.pasta + arquivo, dados, { mode: 0o600 });
    return { nome: limpar(nome).replaceAll('"', "'").slice(-120) || "arquivo", tipo, arquivo };
  }

  /** O que vai para o Claude, ou undefined se a cópia já foi apagada. */
  blocos(a: Anexo): Blocos | undefined {
    if (!existsSync(this.pasta + a.arquivo)) return undefined;
    const dados = readFileSync(this.pasta + a.arquivo);
    if (a.tipo === "text/plain") return [{ type: "document", source: { type: "text", media_type: a.tipo, data: dados.toString("utf-8") } }];
    const data = dados.toString("base64");
    return a.tipo === "application/pdf" ? [{ type: "document", source: { type: "base64", media_type: a.tipo, data } }]
      : [{ type: "image", source: { type: "base64", media_type: a.tipo, data } }];
  }

  apagar(a: Anexo): void {
    rmSync(this.pasta + a.arquivo, { force: true });
  }

  /** Sem data, apaga todos: é a conversa nova. */
  limpar(agora?: Date): void {
    for (const f of readdirSync(this.pasta)) {
      if (!agora || agora.getTime() - statSync(this.pasta + f).mtimeMs > GUARDAR) rmSync(this.pasta + f, { force: true });
    }
  }
}

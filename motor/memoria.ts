// O PERFIL DO USUÁRIO: uma linha por fato. Só muda depois do "Aprovar" na tela,
// que mostra o texto exato. Fica fora do repositório, que é público.

import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { recusa, type Aprovacoes } from "./aprovacoes.ts";

const LIMITE = 4_000;

export class Memoria {
  private arquivo: string;
  private aprovacoes: Aprovacoes;
  constructor(arquivo: string, aprovacoes: Aprovacoes) {
    this.arquivo = arquivo;
    this.aprovacoes = aprovacoes;
  }

  linhas(): string[] {
    if (!existsSync(this.arquivo)) return [];
    return readFileSync(this.arquivo, "utf-8").split("\n").map((l) => l.replace(/^- /, "").trim()).filter(Boolean);
  }

  /** Como o Claude vê o perfil, com os números que `esquecer` usa. */
  emTexto(): string {
    return this.linhas().map((l, i) => `${i + 1}. ${l}`).join("\n") || "(vazio)";
  }

  private gravar(linhas: string[]): void {
    writeFileSync(`${this.arquivo}.tmp`, linhas.map((l) => `- ${l}\n`).join(""), { mode: 0o600 });
    chmodSync(`${this.arquivo}.tmp`, 0o600);
    renameSync(`${this.arquivo}.tmp`, this.arquivo);
  }

  async guardar(texto: string): Promise<string> {
    if (!texto) throw new Error("Falta o texto.");
    if (this.linhas().includes(texto)) return "Isso já está guardado.";
    if ([...this.linhas(), texto].join("\n").length > LIMITE) throw new Error("O perfil está cheio. Proponha apagar algo antes.");
    const r = await this.aprovacoes.pedir("Guardar na memória", texto);
    if (r !== "aprovado") return recusa(r);
    this.gravar([...this.linhas(), texto]);
    return `Guardado: ${texto}`;
  }

  async esquecer(numero: number): Promise<string> {
    const alvo = this.linhas()[numero - 1];
    if (!alvo) throw new Error(`Não existe a linha ${numero} no perfil.`);
    const r = await this.aprovacoes.pedir("Apagar da memória", alvo, "Não dá para desfazer.");
    if (r !== "aprovado") return recusa(r);
    this.gravar(this.linhas().filter((l) => l !== alvo));
    return `Apagado do perfil: ${alvo}. A conversa em si continua no histórico.`;
  }
}

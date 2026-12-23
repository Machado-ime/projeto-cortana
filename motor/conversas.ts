// AS CONVERSAS, só neste computador: a de agora em conversa.json e as antigas, uma
// por arquivo. Abrir uma antiga troca com a de agora; apagar é para sempre.

import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { Anexo } from "./anexos.ts";
import type { Compromisso } from "./compromissos.ts";

// `direto`, em uma resposta, é a pergunta que foi respondida sem o Claude; `email`, ela leu e-mails.
// `falha` marca o que sobrou de uma tentativa que não deu certo e quem respondia: o
// Claude ou a leitura direta dos dados. "Tentar de novo" troca essas mensagens.
export type Mensagem = {
  id: string; de: "voce" | "cortana" | "aviso"; texto: string; hora: number;
  compromisso?: Compromisso; anexo?: Anexo; direto?: string; email?: true; falha?: "claude" | "leitura";
};
// `comAnexo`: a sessão do Claude viu um arquivo ou um e-mail, ou uma conversa recente sobre um.
// `sessoes`: todas as que o Claude Code guardou desta conversa, para apagar junto.
export type Conversa = { sessao?: string; sessoes?: string[]; pedidos?: number; comAnexo?: boolean; mensagens: Mensagem[] };
/** Uma conversa antiga na lista. `trecho` é onde a busca achou o que procurava. */
export type Antiga = { id: string; titulo: string; fim: number; quantas: number; trecho?: string };

const simples = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const cortar = (texto: string, tamanho: number) => { const t = texto.replace(/\s+/g, " ").trim(); return t.length > tamanho ? `${t.slice(0, tamanho).trimEnd()}...` : t; };

export class Conversas {
  private pasta: string;
  private arquivo: string;

  constructor(pasta: string) {
    this.pasta = pasta;
    this.arquivo = `${pasta}conversa.json`;
  }

  private ler(arquivo: string): Conversa {
    const c = JSON.parse(readFileSync(arquivo, "utf-8"));
    if (!Array.isArray(c?.mensagens)) throw new Error("formato desconhecido");
    return c;
  }

  /** A conversa de agora. Um arquivo danificado é posto de lado, nunca apagado. */
  atual(): Conversa {
    if (!existsSync(this.arquivo)) return { mensagens: [] };
    try { return this.ler(this.arquivo); } catch (erro) { console.error(`Conversa danificada: ${(erro as Error).message}`); }
    const guardada = `${this.pasta}danificada-${Date.now()}.json`;
    renameSync(this.arquivo, guardada);
    return { mensagens: [{ id: randomUUID(), de: "aviso", hora: Date.now(), texto: `O arquivo da última conversa estava danificado, então comecei uma nova. O antigo ficou guardado em ${guardada}.` }] };
  }

  gravar(c: Conversa): void {
    writeFileSync(`${this.arquivo}.tmp`, JSON.stringify(c), { mode: 0o600 });
    renameSync(`${this.arquivo}.tmp`, this.arquivo);
  }

  /** Tira a conversa de agora da frente. Sem nenhuma pergunta nem resposta, não há o que guardar. */
  arquivar(c: Conversa): void {
    if (!existsSync(this.arquivo)) return;
    if (c.mensagens.some((m) => m.de !== "aviso")) renameSync(this.arquivo, `${this.pasta}conversa-${Date.now()}.json`);
    else rmSync(this.arquivo);
  }

  private caminho(id: string): string {
    const arquivo = `${this.pasta}conversa-${id}.json`;
    if (!/^\d{1,16}$/.test(id) || !existsSync(arquivo)) throw new Error("Essa conversa não existe mais.");
    return arquivo;
  }

  /** As antigas, da mais nova para a mais velha. A busca não liga para acento nem maiúscula. */
  lista(busca = ""): Antiga[] {
    const procurado = simples(busca.trim());
    return readdirSync(this.pasta).flatMap((nome): Antiga[] => {
      const id = /^conversa-(\d{1,16})\.json$/.exec(nome)?.[1];
      if (!id) return [];
      let mensagens: Mensagem[];
      try { mensagens = this.ler(this.pasta + nome).mensagens; } catch { return []; }
      const achada = procurado ? mensagens.findLast((m) => simples(m.texto).includes(procurado)) : undefined;
      if (procurado && !achada) return [];
      const trecho = achada && cortar(achada.texto.slice(Math.max(0, simples(achada.texto).indexOf(procurado) - 40)), 140);
      return [{ id, titulo: cortar(mensagens.find((m) => m.de === "voce")?.texto ?? "Só resumos e avisos", 80), fim: mensagens.at(-1)?.hora ?? Number(id), quantas: mensagens.length, ...(trecho && { trecho }) }];
    }).sort((a, b) => b.fim - a.fim);
  }

  /** Volta a uma antiga. A de agora vai para a lista. */
  abrir(id: string, deAgora: Conversa): Conversa {
    const arquivo = this.caminho(id);
    const antiga = this.ler(arquivo);
    this.arquivar(deAgora);
    renameSync(arquivo, this.arquivo);
    return antiga;
  }

  /** Devolve as sessões do Claude Code que ainda guardam uma cópia. */
  apagar(id: string): string[] {
    const arquivo = this.caminho(id);
    const { sessoes = [] } = this.ler(arquivo);
    rmSync(arquivo);
    return sessoes;
  }
}

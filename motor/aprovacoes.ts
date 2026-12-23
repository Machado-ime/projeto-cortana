// OS PEDIDOS DE APROVAÇÃO. Cada um espera o botão da tela. Sem resposta, vale "não".

import { randomUUID } from "node:crypto";

/** `atencao`: por que este pedido merece mais cuidado que os comuns. A tela o mostra de outro jeito. */
export type Pedido = { id: string; titulo: string; detalhe: string; expira: number; atencao?: string };
export type Resposta = "aprovado" | "negado" | "expirado" | "ausente" | `corrigir: ${string}`;

export class Aprovacoes {
  /** Em tarefa automática não há quem aprove: todo pedido é recusado na hora. */
  semUsuario = false;
  private abertos = new Map<string, { pedido: Pedido; responder: (r: Resposta) => void }>();
  private aoMudar: () => void;
  private validade: number;

  constructor(aoMudar: () => void = () => {}, validade = 10 * 60_000) {
    this.aoMudar = aoMudar;
    this.validade = validade;
  }

  pedir(titulo: string, detalhe: string, atencao?: string): Promise<Resposta> {
    if (this.semUsuario) return Promise.resolve("ausente");
    const pedido = { id: randomUUID(), titulo, detalhe, expira: Date.now() + this.validade, ...(atencao && { atencao }) };
    return new Promise((ok) => {
      const relogio = setTimeout(() => this.encerrar(pedido.id, "expirado"), this.validade);
      this.abertos.set(pedido.id, { pedido, responder: (r) => { clearTimeout(relogio); ok(r); } });
      this.aoMudar();
    });
  }

  /** Devolve false se o pedido não existe mais: cada um só vale uma vez. */
  encerrar(id: string, resposta: Resposta): boolean {
    const aberto = this.abertos.get(id);
    if (!aberto) return false;
    this.abertos.delete(id);
    aberto.responder(resposta);
    this.aoMudar();
    return true;
  }

  cancelarTodos(): void {
    for (const id of [...this.abertos.keys()]) this.encerrar(id, "expirado");
  }

  lista(): Pedido[] {
    return [...this.abertos.values()].map((a) => a.pedido);
  }
}

/** O que o modelo lê quando a mudança não foi aprovada. */
export function recusa(r: Resposta): string {
  if (r.startsWith("corrigir: ")) return `NADA FOI ALTERADO. O usuário quer corrigir antes: "${r.slice(10)}". Refaça o pedido com essa correção; ele vai aprovar de novo na tela. Se a ferramenta não permitir a correção, explique.`;
  const motivo = { negado: "o usuário negou", expirado: "o pedido expirou ou foi cancelado", ausente: "esta é uma tarefa automática, sem o usuário presente", aprovado: "" }[r as "negado"];
  return `NADA FOI ALTERADO: ${motivo}. Não tente de novo sem o usuário pedir.`;
}

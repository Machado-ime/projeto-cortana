// OS PEDIDOS DE APROVAÇÃO. Cada um espera o botão da tela. Sem resposta, vale "não".

import { randomUUID } from "node:crypto";

/** `atencao`: por que este pedido merece mais cuidado que os comuns. A tela o mostra de outro jeito.
 *  `itens`: são várias mudanças, cada uma com a sua caixa; `detalhe` traz o texto de todas. */
export type Pedido = { id: string; titulo: string; detalhe: string; expira: number; atencao?: string; itens?: string[] };
export type Resposta = "aprovado" | "negado" | "expirado" | "ausente" | `corrigir: ${string}`;
/** O que a tela mostra, com o nome na primeira linha, e o que fazer depois do sim. */
export type Mudanca = { texto: string; fazer: () => Promise<string> };

export class Aprovacoes {
  /** Em tarefa automática não há quem aprove: todo pedido é recusado na hora. */
  semUsuario = false;
  private abertos = new Map<string, { pedido: Pedido; responder: (r: Resposta, marcados?: number[]) => void }>();
  private aoMudar: () => void;
  private validade: number;

  constructor(aoMudar: () => void = () => {}, validade = 10 * 60_000) {
    this.aoMudar = aoMudar;
    this.validade = validade;
  }

  private abrir(novo: Omit<Pedido, "id" | "expira">): Promise<[Resposta, number[]?]> {
    if (this.semUsuario) return Promise.resolve(["ausente"]);
    const pedido = { id: randomUUID(), expira: Date.now() + this.validade, ...novo };
    return new Promise((ok) => {
      const relogio = setTimeout(() => this.encerrar(pedido.id, "expirado"), this.validade);
      this.abertos.set(pedido.id, { pedido, responder: (...r) => { clearTimeout(relogio); ok(r); } });
      this.aoMudar();
    });
  }

  async pedir(titulo: string, detalhe: string, atencao?: string): Promise<Resposta> {
    return (await this.abrir({ titulo, detalhe, ...(atencao && { atencao }) }))[0];
  }

  /** Um pedido só para várias mudanças. Faz, na ordem, as que ele deixou marcadas, e devolve o que o modelo lê. */
  async fazer(titulo: string, mudancas: Mudanca[], atencao?: string): Promise<{ resposta: Resposta; texto: string }> {
    const itens = mudancas.map((m) => m.texto), nome = (m: Mudanca) => m.texto.split("\n")[0];
    const [resposta, marcados] = await this.abrir({ titulo, detalhe: itens.join("\n\n"), ...(itens.length > 1 && { itens }), ...(atencao && { atencao }) });
    const sim = mudancas.filter((_, n) => !marcados || marcados.includes(n));
    const fora = mudancas.filter((m) => !sim.includes(m)).map(nome).join("; ");
    if (resposta !== "aprovado") return { resposta, texto: `${recusa(resposta)}${fora && ` Ele também desmarcou, e não quer: ${fora}.`}` };
    if (mudancas.length === 1) return { resposta, texto: await mudancas[0].fazer() }; // se falhar, a ferramenta falha
    const linhas: string[] = [];
    for (const m of sim) linhas.push(await m.fazer().catch((e: Error) => `NÃO FOI FEITO: ${nome(m)}. ${e.message}`));
    if (fora) linhas.push(`ELE DESMARCOU, e não foi feito: ${fora}. Não tente de novo sem ele pedir.`);
    return { resposta, texto: linhas.join("\n") };
  }

  /** Devolve false se o pedido não existe mais: cada um só vale uma vez. */
  encerrar(id: string, resposta: Resposta, marcados?: number[]): boolean {
    const aberto = this.abertos.get(id);
    if (!aberto) return false;
    this.abertos.delete(id);
    aberto.responder(resposta, marcados);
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

// O CLAUDE JÁ ABERTO. Cada resposta usa um processo novo do Claude Code, com a ponte
// do Meal Planner: medido, 1,3 a 3,3 s antes da primeira palavra. Aqui ele é aberto
// antes, quando a tela abre ou você começa a escrever ou falar, e espera a mensagem.
// Serve uma vez só. Se algo mudou no meio, é descartado e a resposta abre outro.

import { freemem } from "node:os";
import type { Options, WarmQuery } from "@anthropic-ai/claude-agent-sdk";

const VALIDADE = 10 * 60_000; // esperando, ocupa uns 300 MB
const MEMORIA_MINIMA = 1.2 * 1024 ** 3; // com menos que isso livre, não vale a pena

export type Abrir = (p: { options: Options }) => Promise<WarmQuery>;
export type Aberto = { controle: AbortController; claude: Promise<WarmQuery> };

export class ClaudeAberto {
  private guardado?: Aberto & { chave: string; relogio: ReturnType<typeof setTimeout> };
  private abrir: Abrir;
  private validade: number;
  private livre: () => number;

  constructor(abrir: Abrir, validade = VALIDADE, livre = freemem) {
    this.abrir = abrir;
    this.validade = validade;
    this.livre = livre;
  }

  /** `chave` resume tudo o que a sessão recebe ao abrir. Chamar de novo só renova o prazo. */
  preparar(chave: string, opcoes: (controle: AbortController) => Options): void {
    if (this.guardado?.chave === chave) return void this.guardado.relogio.refresh();
    this.largar();
    if (this.livre() < MEMORIA_MINIMA) return;
    const controle = new AbortController();
    const claude = this.abrir({ options: opcoes(controle) });
    const relogio = setTimeout(() => this.largar(), this.validade).unref();
    const novo = { chave, controle, claude, relogio };
    this.guardado = novo;
    claude.catch((e: Error) => {
      if (!controle.signal.aborted) console.warn(`Claude antecipado: ${e.message}`);
      if (this.guardado === novo) this.largar();
    });
  }

  /** Entrega o que estava aberto, se ainda serve. */
  pegar(chave: string): Aberto | undefined {
    const g = this.guardado;
    if (g?.chave !== chave) return void this.largar();
    clearTimeout(g.relogio);
    this.guardado = undefined;
    return g;
  }

  largar(): void {
    const g = this.guardado;
    if (!g) return;
    this.guardado = undefined;
    clearTimeout(g.relogio);
    g.claude.then((c) => c.close(), () => {});
    g.controle.abort();
  }
}

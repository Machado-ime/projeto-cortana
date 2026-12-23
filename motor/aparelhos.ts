// OS APARELHOS AUTORIZADOS: quem pode usar a Cortana de fora deste computador.
// O código nasce na tela deste computador, vale poucos minutos e uma vez só. O
// telefone troca o código por uma chave; aqui fica só o resumo dela (SHA-256).

import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IncomingHttpHeaders } from "node:http";
import { limpar } from "./ferramentas.ts";

type Guardado = { id: string; nome: string; resumo: string; criado: number; visto: number };
export type Aparelho = Omit<Guardado, "resumo">;
/** O endereço do acesso de fora. Sem o arquivo remoto.json, a porta dele nem abre. */
export type Remoto = { endereco: string; usuario: string; porta: number };

const VALIDADE_DO_CODIGO = 5 * 60_000;
const TENTATIVAS = 5;
const SEM_USO = 90 * 86_400_000; // depois disso, o aparelho precisa entrar de novo
const HORA = 3_600_000;
const MAXIMO = 10;
const COOKIE = "__Host-cortana"; // o prefixo obriga HTTPS e impede outro endereço de gravar por cima

const resumir = (chave: string) => createHash("sha256").update(chave).digest("hex");
const iguais = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export class Aparelhos {
  private arquivo: string;
  private agora: () => number;
  private lista: Guardado[] = [];
  private aberto?: { codigo: string; expira: number; erros: number };

  constructor(arquivo: string, agora = Date.now) {
    this.arquivo = arquivo;
    this.agora = agora;
    try { this.lista = JSON.parse(readFileSync(arquivo, "utf-8")); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error(`Aparelhos: ${(e as Error).message}`); }
  }

  private gravar(): void {
    writeFileSync(`${this.arquivo}.tmp`, JSON.stringify(this.lista), { mode: 0o600 });
    renameSync(`${this.arquivo}.tmp`, this.arquivo);
  }

  private limparVencidos(): void {
    if (this.aberto && this.agora() >= this.aberto.expira) this.aberto = undefined;
    this.lista = this.lista.filter((a) => this.agora() - a.visto < SEM_USO);
  }

  /** O que a tela deste computador mostra. As chaves nunca saem daqui. */
  ver(): { codigo: { codigo: string; expira: number } | null; aparelhos: Aparelho[] } {
    this.limparVencidos();
    return {
      codigo: this.aberto ? { codigo: this.aberto.codigo, expira: this.aberto.expira } : null,
      aparelhos: this.lista.map(({ id, nome, criado, visto }) => ({ id, nome, criado, visto })),
    };
  }

  novoCodigo(): void {
    this.limparVencidos();
    if (this.lista.length >= MAXIMO) throw new Error(`Já são ${MAXIMO} aparelhos. Remova um antes.`);
    this.aberto = { codigo: String(randomInt(100_000_000)).padStart(8, "0"), expira: this.agora() + VALIDADE_DO_CODIGO, erros: 0 };
  }

  cancelarCodigo(): void { this.aberto = undefined; }

  /** Troca o código por uma chave. Errar 5 vezes cancela o código. */
  entrar(codigo: string, nome: string): string | undefined {
    this.limparVencidos();
    if (!this.aberto) return undefined;
    if (!iguais(resumir(codigo.replace(/\D/g, "")), resumir(this.aberto.codigo))) {
      if (++this.aberto.erros >= TENTATIVAS) this.aberto = undefined;
      return undefined;
    }
    this.aberto = undefined;
    const chave = randomBytes(32).toString("base64url");
    const agora = this.agora();
    this.lista.push({ id: randomUUID(), nome: limpar(nome).slice(0, 40) || "Aparelho sem nome", resumo: resumir(chave), criado: agora, visto: agora });
    this.gravar();
    return chave;
  }

  /** De quem é a chave, ou undefined se ela não vale. */
  conferir(chave: string | undefined): string | undefined {
    if (!chave) return undefined;
    this.limparVencidos();
    const resumo = resumir(chave);
    const dono = this.lista.find((a) => iguais(a.resumo, resumo));
    if (dono && this.agora() - dono.visto > HORA) { dono.visto = this.agora(); this.gravar(); }
    return dono?.id;
  }

  remover(id: string): boolean {
    const antes = this.lista.length;
    this.lista = this.lista.filter((a) => a.id !== id);
    if (this.lista.length === antes) return false;
    this.gravar();
    return true;
  }
}

export const chaveDoCookie = (h: IncomingHttpHeaders) => h.cookie?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
export const cookie = (chave: string) => `${COOKIE}=${chave}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${chave ? 400 * 86_400 : 0}`;

/** Lê o remoto.json. Se estiver errado, o acesso de fora fica desligado, e o resto funciona. */
export function lerRemoto(arquivo: string): Remoto | undefined {
  let texto: string;
  try { texto = readFileSync(arquivo, "utf-8"); } catch { return undefined; }
  try {
    const { endereco, usuario, porta = 5191 } = JSON.parse(texto);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(endereco) || typeof usuario !== "string" || !usuario || !Number.isInteger(porta)) throw new Error("falta o endereço ou o usuário");
    return { endereco, usuario, porta };
  } catch (e) {
    console.error(`Acesso de fora desligado, remoto.json com erro: ${(e as Error).message}`);
    return undefined;
  }
}

/** O pedido veio pela rede privada, do dono e da própria página? O Tailscale Serve põe o usuário e apaga o que vier forjado; pelo Funnel, que é público, ele não vem. */
export function veioPelaRedePrivada(h: IncomingHttpHeaders, r: Remoto): boolean {
  return h.host === r.endereco && (!h.origin || h.origin === `https://${r.endereco}`) && h["tailscale-user-login"] === r.usuario;
}

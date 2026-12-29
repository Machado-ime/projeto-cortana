// A CHAVE DO TELEFONE QUE MANDA AS MEDIDAS. Nasce na tela deste computador, vai no QR code e assina cada envio.
// Serve só para entregar medidas: com ela não dá para ler nada nem usar a Cortana.
// Aqui a chave fica inteira, e não só o resumo, porque é com ela que se confere a assinatura.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

export const ROTA = "/motor/saude/receber";
export const MAXIMO_DO_ENVIO = 16 * 1024 * 1024; // o app pede ao menos 10 MB
const VALIDADE = 15 * 60_000; // dá tempo de abrir o app e achar o leitor

type Chave = { segredo: string; criado: number; /** Ele mandou parar de guardar, sem desligar o telefone. */ pausado?: true };
export type Codigo = { link: string; endereco: string; segredo: string; expira: number };

export class Relogio {
  private arquivo: string;
  private agora: () => number;
  private chave?: Chave;
  /** Só vale, e só vai para o disco, quando o telefone a usar. Até lá, a anterior continua. */
  private nova?: { segredo: string; expira: number };

  constructor(arquivo: string, agora = Date.now) {
    this.arquivo = arquivo;
    this.agora = agora;
    try {
      const { segredo, criado, pausado } = JSON.parse(readFileSync(arquivo, "utf-8"));
      if (typeof segredo !== "string" || segredo.length < 40) throw new Error();
      this.chave = { segredo, criado, ...(pausado === true && { pausado }) };
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("Relógio: não consegui ler a chave do telefone. Ligue-o de novo."); } // o texto do erro traria um pedaço dela
  }

  private pendente() {
    if (this.nova && this.agora() >= this.nova.expira) this.nova = undefined;
    return this.nova;
  }

  /** Há alguma chave que valha? Sem isto, o envio nem é lido. */
  get aceita(): boolean { return !!(this.chave || this.pendente()); }

  ver(endereco: string): { ligado: number | null; pausado: boolean; codigo: Codigo | null } {
    const n = this.pendente(), url = `https://${endereco}${ROTA}`;
    // O formato é o do app (docs/pairing.md). O endereço próprio dele, e não o https, para a chave não passar por site nenhum.
    const campos = n && [["v", "1"], ["url", url], ["secret", n.segredo], ["name", "Cortana"], ["sources", "health_connect"]].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
    return { ligado: this.chave?.criado ?? null, pausado: this.pausado, codigo: n ? { link: `lifedashboard://pair#${campos}`, endereco: url, segredo: n.segredo, expira: n.expira } : null };
  }

  get pausado(): boolean { return !!this.chave?.pausado; }
  /** Fica no disco: um reinício não volta a receber sozinho. Ligar um telefone pelo QR code volta. */
  pausar(sim: boolean): void {
    if (this.chave && this.pausado !== sim) this.guardar({ segredo: this.chave.segredo, criado: this.chave.criado, ...(sim && { pausado: true }) });
  }
  private guardar(chave: Chave): void {
    writeFileSync(`${this.arquivo}.tmp`, JSON.stringify(chave), { mode: 0o600 });
    renameSync(`${this.arquivo}.tmp`, this.arquivo);
    this.chave = chave;
  }

  novoCodigo(): void { this.nova = { segredo: randomBytes(32).toString("base64url"), expira: this.agora() + VALIDADE }; }
  cancelarCodigo(): void { this.nova = undefined; }

  /** Confere a assinatura do envio. "nova": é o primeiro com a chave nova, que toma o lugar da anterior. */
  conferir(corpo: Buffer, assinatura: unknown): "atual" | "nova" | undefined {
    if (typeof assinatura !== "string" || !/^sha256=[0-9a-f]{64}$/.test(assinatura)) return undefined;
    const veio = Buffer.from(assinatura.slice(7), "hex"), assina = (segredo: string) => timingSafeEqual(createHmac("sha256", segredo).update(corpo).digest(), veio);
    if (this.chave && assina(this.chave.segredo)) return "atual";
    const n = this.pendente();
    if (!n || !assina(n.segredo)) return undefined;
    this.guardar({ segredo: n.segredo, criado: this.agora() });
    this.nova = undefined;
    return "nova";
  }

  desligar(): void { this.chave = this.nova = undefined; rmSync(this.arquivo, { force: true }); }
}

// AS FALHAS DO CLAUDE, EM PORTUGUÊS. Acompanha cada resposta: enquanto ele insiste,
// diz o que está havendo; sem internet, desiste em uns 10 segundos, em vez dos 3
// minutos que o Claude Code tentaria.

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

const DESISTIR = 5; // tentativas seguidas sem nenhuma resposta da rede
const SEM_REDE = /\b(?:EAI_AGAIN|ENOTFOUND|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|ECONNRESET|ETIMEDOUT)\b|can't reach|connection error|timed out/i;
const SEM_INTERNET = "estou sem internet. Enquanto isso, só as tarefas e os vencimentos funcionam.";
const LOGIN = "o login do Claude venceu. No terminal do Ubuntu, rode: claude auth login";
const MOTIVOS: Record<string, string> = {
  overloaded: "os servidores do Claude estão cheios agora. Tente daqui a pouco.",
  server_error: "os servidores do Claude estão com problema agora. Tente daqui a pouco.",
  authentication_failed: LOGIN,
  oauth_org_not_allowed: LOGIN,
  billing_error: "a assinatura do Claude está com um problema de pagamento. Veja em claude.ai.",
  account_on_hold: "a conta do Claude está bloqueada. Veja em claude.ai.",
  verification_required: "a conta do Claude pede uma verificação. Veja em claude.ai.",
  max_output_tokens: "a resposta ficou longa demais. Peça por partes.",
};

/** "às 18:00", ou "em 26/12 às 18:00" se não for hoje. O Claude Code manda em segundos. */
function hora(momento: number, agora: Date): string {
  const d = new Date(momento < 1e12 ? momento * 1000 : momento);
  const dia = d.toDateString() === agora.toDateString() ? "" : `em ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} `;
  return `${dia}às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

/** Um por resposta. */
export class Vigia {
  private motivo = "";
  private volta?: number;

  /** Olha cada mensagem. Devolve o que mostrar enquanto o Claude tenta de novo. */
  ver(m: SDKMessage): string | undefined {
    if (m.type === "assistant" && m.error) this.motivo = m.error;
    if (m.type === "rate_limit_event" && m.rate_limit_info.status === "rejected") this.volta = m.rate_limit_info.resetsAt;
    if (m.type !== "system" || m.subtype !== "api_retry") return undefined;
    if (m.error_status !== null) return "O Claude está ocupado. Tentando de novo";
    this.motivo = "rede";
    if (m.attempt >= DESISTIR) throw new Error(SEM_INTERNET);
    return "Sem resposta da internet. Tentando de novo";
  }

  /** O erro em português. Um que não é conhecido fica como veio. */
  explicar(erro: string, agora = new Date()): string {
    if (SEM_REDE.test(erro)) this.motivo = "rede";
    if (this.motivo === "rede") return SEM_INTERNET;
    if (this.motivo === "rate_limit") return `o limite do seu plano do Claude acabou por agora.${this.volta ? ` Volta ${hora(this.volta, agora)}.` : ""}`;
    if (MOTIVOS[this.motivo]) return MOTIVOS[this.motivo];
    if (/process exited|exited with code/i.test(erro)) return "o programa do Claude fechou antes de terminar.";
    return erro.replace(/^API Error: /, "");
  }

  /** O problema pode ser o arquivo enviado? Mandá-lo de novo falharia do mesmo jeito. Usar depois de explicar(). */
  get culpaDoArquivo(): boolean {
    return ["", "invalid_request", "unknown"].includes(this.motivo);
  }
}

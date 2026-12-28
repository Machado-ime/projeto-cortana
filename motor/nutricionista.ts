// O AGENTE DE NUTRIÇÃO. Um Claude separado lê o que ele disse que comeu e escolhe, na lista de alimentos, qual é cada um
// e a quantidade. Ele recebe só a frase e a lista: não vê a conversa, a agenda nem o perfil, e não tem nenhuma ferramenta.
// A Nutrição monta o pedido (meal-planner/agente/instrucoes.md), confere a resposta, faz as contas e guarda tudo.

import type { Options, query } from "@anthropic-ai/claude-agent-sdk";
import { Vigia } from "./falhas.ts";
import { chaveDaNutricao, enderecoDaNutricao } from "./refeicoes.ts";

export const MODELO_DA_NUTRICAO = process.env.CORTANA_MODELO_NUTRICAO || "claude-sonnet-5-5"; // para trocar por um modelo local depois
const DEMORA = 60_000;

export type Refeicao = { texto: string; data?: string | null; refeicao?: string | null };
type Resposta = { codigo: number; corpo: any };
type Quem = "cortana" | "navegador"; // com que chave falar com a Nutrição
export type Leitor = (pedido: Refeicao, de: Quem, sinal?: AbortSignal) => Promise<{ interpretacao?: number; aviso?: string }>;

async function chamar(rota: string, corpo: object, de: Quem): Promise<Resposta> {
  const chave = await chaveDaNutricao(de);
  const r = await fetch(`${enderecoDaNutricao()}/api/${rota}`, {
    method: "POST", body: JSON.stringify(corpo), redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: { "content-type": "application/json", ...(de === "cortana" ? { authorization: `Bearer ${chave}` } : { cookie: `meal_planner=${chave}` }) },
  });
  return { codigo: r.status, corpo: await r.json().catch(() => ({})) };
}

/** Uma pergunta, uma resposta no formato pedido. */
async function perguntar(p: { sistema: string; pergunta: string; esquema: Record<string, unknown> }, base: Options, motor: typeof query, sinal?: AbortSignal): Promise<string> {
  const controle = new AbortController(), vigia = new Vigia(), parar = () => controle.abort();
  const alarme = setTimeout(parar, DEMORA);
  sinal?.addEventListener("abort", parar);
  try {
    for await (const m of motor({ prompt: p.pergunta, options: {
      ...base, model: MODELO_DA_NUTRICAO, abortController: controle, systemPrompt: p.sistema, persistSession: false, maxTurns: 4, effort: "low",
      tools: [], outputFormat: { type: "json_schema", schema: p.esquema },
    } })) {
      vigia.ver(m);
      if (m.type !== "result") continue;
      if (m.subtype !== "success") throw new Error("ele não chegou a uma resposta.");
      if (m.is_error) throw new Error(vigia.explicar(m.result));
      return m.structured_output === undefined ? m.result : JSON.stringify(m.structured_output);
    }
    throw new Error("ele não respondeu.");
  } catch (erro) {
    if (sinal?.aborted) throw new Error("foi interrompido.");
    throw new Error(controle.signal.aborted ? "ele demorou demais." : vigia.explicar((erro as Error).message));
  } finally {
    clearTimeout(alarme);
    sinal?.removeEventListener("abort", parar);
  }
}

/** Lê a frase com o agente e devolve o número da leitura. Sem número, quem lê são as regras da Nutrição; `aviso` diz por quê. */
export const criarLeitor = (base: () => Options, motor: typeof query): Leitor => async (pedido, de, sinal) => {
  const p = await chamar("agente/pedido", pedido, de);
  if (p.codigo !== 200) throw Object.assign(new Error(String(p.corpo.erro ?? "A Nutrição não respondeu.")), { codigo: p.codigo });
  if (p.corpo.regras) return {}; // "o mesmo de ontem": é só copiar
  const comecou = Date.now();
  let resposta = "", erro = "";
  try { resposta = await perguntar(p.corpo, base(), motor, sinal); } catch (e) { erro = (e as Error).message; }
  const ms = Date.now() - comecou;
  const r = await chamar(`agente/${p.corpo.id}/resposta`, { resposta, modelo: MODELO_DA_NUTRICAO, ms, erro: erro.slice(0, 300) }, de);
  console.log(`nutrição: agente ${erro || r.codigo !== 200 ? "falhou" : "respondeu"} em ${(ms / 1000).toFixed(1)} s`); // nunca a frase
  if (!erro && r.codigo === 200) return { interpretacao: p.corpo.id };
  return { aviso: `O agente não leu esta: ${erro || "a resposta veio fora do formato."} Li por regras simples, então confira com mais atenção.` };
};

/** Da tela: a frase vira ficha, à espera da aprovação dele. */
export async function criarFicha(pedido: Refeicao, ler: Leitor): Promise<Resposta> {
  try {
    const { interpretacao, aviso } = await ler(pedido, "navegador");
    const r = await chamar("fichas", interpretacao ? { interpretacao } : pedido, "navegador");
    return aviso && r.codigo === 200 ? { ...r, corpo: { ...r.corpo, aviso } } : r;
  } catch (erro) {
    const { codigo, message } = erro as Error & { codigo?: number };
    if (codigo) return { codigo, corpo: { erro: message } };
    console.warn(`Nutrição: ${message}`);
    return { codigo: 502, corpo: { erro: "A Nutrição está desligada ou não respondeu." } };
  }
}

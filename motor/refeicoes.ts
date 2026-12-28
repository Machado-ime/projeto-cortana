// AS REFEIÇÕES NO PAINEL TAREFAS, pela API da Nutrição, com a chave da Cortana. Não usa IA:
// quem entende a frase é a Nutrição, por regras. Anotar tem dois passos: primeiro a tela mostra
// o que foi entendido, sem gravar nada; o clique em Gravar é a aprovação. Em Repetir, a tela já
// mostra o que será gravado, então basta um clique.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { maiuscula, nomeDoDia, type Entendida, type Refeicoes } from "../frontend/src/motor/tarefas.ts";
import { limpar } from "./ferramentas.ts";

export const enderecoDaNutricao = () => `http://127.0.0.1:${process.env.MEAL_PLANNER_PORTA || 5180}`;
/** "cortana" pede confirmação para gravar e não muda metas nem preferências; "navegador" é ele mesmo, na tela. */
export const chaveDaNutricao = async (de: "cortana" | "navegador") => (await readFile(`${process.env.MEAL_PLANNER_SEGREDOS || `${homedir()}/.config/cortana/meal-planner`}/${de}.token`, "utf-8")).trim();
export const nutricaoNoAr = () => fetch(enderecoDaNutricao(), { signal: AbortSignal.timeout(2_000) }).then(() => true, () => false);

async function api(rota: string, corpo?: object): Promise<any> {
  const r = await fetch(`${enderecoDaNutricao()}/api/${rota}`, {
    headers: { authorization: `Bearer ${await chaveDaNutricao("cortana")}`, "content-type": "application/json" }, redirect: "error", signal: AbortSignal.timeout(4_000), ...(corpo && { method: "POST", body: JSON.stringify(corpo) }),
  });
  if (r.status === 404 && rota.startsWith("plano?")) return { refeicoes: [] }; // semana sem planejamento
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(typeof d.erro === "string" ? limpar(d.erro) : `erro ${r.status}`), { recusou: true });
  return d;
}
/** O modelo local das sugestões: qual é, se está aqui e se as restrições confirmadas o liberam. false: a Nutrição não respondeu. */
export async function iaDaNutricao(): Promise<{ modelo: string; instalado: boolean; liberada: boolean } | false> {
  try {
    const [{ ia }, preferencias] = await Promise.all([api("estado"), api("preferencias")]);
    return { modelo: String(ia.modelo), instalado: ia.disponivel === true, liberada: preferencias.restricoes_confirmadas === true };
  } catch { return false; }
}
/** Uma recusa da Nutrição já diz o que houve; o resto é ela fora do ar. */
const explicar = (erro: unknown) => (erro as { recusou?: true }).recusou ? (erro as Error).message : "A Nutrição está desligada ou não respondeu.";

/** O que foi comido hoje e o que está planejado. */
export async function lerRefeicoes(dias: string[]): Promise<Refeicoes> {
  try {
    // Os 7 dias podem cair em duas semanas do planejamento.
    const [d, ...semanas] = await Promise.all([api(`registro?data=${dias[0]}`), api(`plano?semana=${dias[0]}`), api(`plano?semana=${dias.at(-1)}`)]);
    const planejadas = new Map(semanas.flatMap((s) => s.refeicoes).filter((m) => dias.includes(m.data)).map((m) => [m.id, { dia: m.data, nome: m.tipo, prato: limpar(m.nome) }]));
    const anteriores = d.refeicoes.filter((r: any) => r.anterior).map(({ refeicao, anterior: a }: any) => ({ nome: refeicao, dia: a.data, itens: a.itens.map(limpar), kcal: a.total.kcal, codigo: `igual:${a.data}:${refeicao}` }));
    return {
      ...(anteriores.length && { anteriores }), agora: d.agora, hoje: d.refeicoes.map((r: any) => ({ nome: r.refeicao, itens: r.itens.map((i: any) => limpar(i.nome)) })), planejadas: [...planejadas.values()],
      ...(d.itens && { total: { kcal: d.total.kcal, proteina: d.total.proteina, faltam: !!(d.total.faltam.kcal || d.total.faltam.proteina) } }),
      metas: d.metas.map((m: any) => ({ nutriente: m.nutriente, texto: m.texto, situacao: m.situacao })),
    };
  } catch (erro) {
    console.warn(`Refeições: ${(erro as Error).message}`);
    return { falha: "A Nutrição está desligada ou não respondeu." };
  }
}

export class Anotador {
  private codigos = new Set<string>(); // só vale gravar o que foi entendido e mostrado por aqui

  /** Entende a frase e devolve o que seria gravado ou o que falta dizer. */
  async entender(texto: string, refeicao: string, hoje = new Date().toLocaleDateString("en-CA")): Promise<Entendida> {
    const d = await api("registro/frase", { texto, refeicao }).catch((e) => { throw new Error(explicar(e)); });
    if (d.perguntas) return { itens: [], notas: d.perguntas.length ? d.perguntas.map((p: any) => limpar(p.pergunta)) : ["Não achei nenhum alimento nessa frase."] };
    this.codigos.add(d.codigo);
    const { data, itens } = d.efeito_previsto;
    return {
      codigo: d.codigo, notas: (d.avisos ?? []).map(limpar),
      itens: itens.map((i: any) => {
        const outra = [i.refeicao !== refeicao && maiuscula(i.refeicao), data !== hoje && nomeDoDia(data, hoje)].filter(Boolean).join(", "); // "ontem no jantar 1 pizza"
        return limpar(`${i.nome}, ${i.texto}${i.kcal === null ? ", sem valor de calorias" : `, ${Math.round(i.kcal)} kcal`}${outra ? ` (${outra})` : ""}`);
      }),
    };
  }

  async gravar(codigo: string): Promise<void> {
    const [, de, refeicao] = /^igual:(\d{4}-\d\d-\d\d):(.+)$/.exec(codigo) ?? [];
    if (de) return this.repetir(de, refeicao);
    if (!this.codigos.delete(codigo)) throw new Error("Isso já foi gravado ou não vale mais. Escreva de novo.");
    await api(`pendencias/${encodeURIComponent(codigo)}/confirmar`, {}).catch((e) => { throw new Error(`Não gravei: ${explicar(e)}`); });
  }

  /** A mesma refeição de outro dia, hoje. Só na que ainda está vazia: um segundo clique não grava em dobro. */
  private async repetir(de: string, refeicao: string): Promise<void> {
    const itensDe = async (rota: string) => (await api(rota)).refeicoes.find((r: any) => r.refeicao === refeicao)?.itens ?? [];
    try {
      const [hoje, antes] = await Promise.all([itensDe("registro"), itensDe(`registro?data=${de}`)]);
      if (hoje.length || !antes.length) throw Object.assign(new Error(hoje.length ? "essa refeição já tem algo anotado hoje." : "não achei essa refeição."), { recusou: true });
      const { codigo } = await api("registro", { itens: antes.map(({ codigo, quantidade, medida }: any) => ({ codigo, quantidade, medida, refeicao })) });
      await api(`pendencias/${encodeURIComponent(codigo)}/confirmar`, {});
    } catch (e) { throw new Error(`Não gravei: ${explicar(e)}`); }
  }
}

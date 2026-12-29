// O PAINEL SAÚDE, sem tela e sem rede: o formato do que o motor manda e as contas em cima dele.
// Nada aqui diz se um valor é bom ou ruim: só compara cada medida com as suas últimas semanas.

import { duracao, maisDias } from "./tarefas.ts";

/** O painel Saúde aparece? Desligado a pedido dele em 29/12/2026, com o código e as medidas guardados. true: volta ao menu,
 *  aos comandos da tela, ao mapa dos Agentes e às regras da Cortana. A aba Medidas da Nutrição não depende disto. */
export const SAUDE_NA_TELA: boolean = false;

export type Medida = "repouso" | "variabilidade" | "oxigenio" | "respiracao" | "pressao" | "sono" | "passos" | "peso";
export type Fase = "acordado" | "rem" | "leve" | "profundo";
export type Trecho = { fase: Fase; minutos: number };
/** `de`: a hora em que dormiu, que costuma ser do dia anterior. Os trechos vêm em seguida, sem buracos. */
export type Sono = { de: string; trechos: Trecho[] };
export type Treino = { nome: string; de: string; minutos: number; kcal?: number; media?: number };
/** Um dia já somado. O que não foi medido não vem: falta de dado nunca é zero. */
export type DiaDeSaude = {
  data: string; valores: Partial<Record<Medida, number>>;
  /** A segunda parte da pressão; a primeira é `valores.pressao`. */
  minima?: number;
  /** As fases. Pode faltar mesmo com `valores.sono`: há relógio que manda só a duração. */
  sono?: Sono; batimentos: { hora: number; menor: number; maior: number }[]; treinos: Treino[];
};
/** O que /motor/saude devolve. Dias em ordem, sem pular nenhum; o último é hoje. */
export type SaudeNaTela = { origem: { nome: string; exemplo: boolean; em: number; recebido?: number; /** Ele desligou o recebimento. */ pausado?: true }; dias: DiaDeSaude[] };

type Descricao = { nome: string; unidade: string; casas?: number; barras?: true; /** Não se mede todo dia. */ avulsa?: true; explica: string };
export const MEDIDAS: Record<Medida, Descricao> = {
  repouso: { nome: "Batimento em repouso", unidade: "bpm", explica: "Batimentos por minuto com o corpo parado." },
  variabilidade: { nome: "Variabilidade", unidade: "ms", explica: "Quanto muda o intervalo entre um batimento e outro. Média da noite ou, sem ela, do dia." },
  oxigenio: { nome: "Oxigênio no sangue", unidade: "%", explica: "Média da noite ou, sem ela, do dia." },
  respiracao: { nome: "Respiração", unidade: "por min", casas: 1, explica: "Respirações por minuto. Média da noite ou, sem ela, do dia." },
  pressao: { nome: "Pressão", unidade: "mmHg", avulsa: true, explica: "Só aparece nos dias em que você mediu." },
  sono: { nome: "Sono", unidade: "", barras: true, explica: "Tempo dormindo, sem contar o que ficou acordado." },
  passos: { nome: "Passos", unidade: "", barras: true, explica: "Total do dia." },
  peso: { nome: "Peso", unidade: "kg", casas: 1, avulsa: true, explica: "Só aparece nos dias em que você se pesou." },
};
export const ORDEM = Object.keys(MEDIDAS) as Medida[];
export const FASES: [Fase, string][] = [["acordado", "Acordado"], ["rem", "REM"], ["leve", "Leve"], ["profundo", "Profundo"]];

const numero = (v: number, casas = 0) => v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
/** O valor como se lê, sem a unidade. */
export const escrever = (m: Medida, v: number, minima?: number) =>
  m === "sono" ? duracao(Math.round(v)) : m === "pressao" && minima !== undefined ? `${numero(v)}/${numero(minima)}` : numero(v, MEDIDAS[m].casas);
export const comUnidade = (m: Medida, v: number, minima?: number) => `${escrever(m, v, minima)}${MEDIDAS[m].unidade === "%" ? "" : " "}${MEDIDAS[m].unidade}`.trim();

export const dormido = (s: Sono) => s.trechos.reduce((t, x) => t + (x.fase === "acordado" ? 0 : x.minutos), 0);
export const porFase = (s: Sono) => FASES.map(([fase, nome]) => ({ fase, nome, minutos: s.trechos.reduce((t, x) => t + (x.fase === fase ? x.minutos : 0), 0) }));

const SEMANAS = 28, MINIMO = 7;
export type Costume = { de: number; ate: number };
/** Entre quais valores a medida costuma ficar: 9 em cada 10 dos 28 dias anteriores. Com menos de 7 medidas, ainda não dá para dizer. */
export function costume(dias: DiaDeSaude[], medida: Medida, data: string): Costume | undefined {
  const inicio = maisDias(data, -SEMANAS);
  const v = dias.flatMap((d) => (d.data >= inicio && d.data < data && d.valores[medida] !== undefined ? [d.valores[medida]!] : [])).sort((a, b) => a - b);
  if (v.length < MINIMO) return undefined;
  const corte = (p: number) => { const i = p * (v.length - 1), n = Math.floor(i); return v[n] + (v[Math.min(n + 1, v.length - 1)] - v[n]) * (i - n); };
  return { de: corte(0.05), ate: corte(0.95) };
}

export type Lugar = "abaixo" | "dentro" | "acima";
export type Resumo = { medida: Medida; valor?: number; minima?: number; costume?: Costume; lugar?: Lugar; parcial?: true };
/** Uma medida em um dia. Os passos de hoje ainda estão sendo contados, então não são comparados. */
export function resumir(dias: DiaDeSaude[], medida: Medida, data: string): Resumo {
  const dia = dias.find((d) => d.data === data), valor = dia?.valores[medida], faixa = costume(dias, medida, data);
  const parcial = medida === "passos" && data === dias.at(-1)?.data;
  // Compara como se lê: 61,4 aparece como 61 e não pode sair "acima de 61".
  const p = 10 ** (MEDIDAS[medida].casas ?? 0), lido = (n: number) => Math.round(n * p) / p;
  const lugar = valor === undefined || !faixa || parcial ? undefined : lido(valor) < lido(faixa.de) ? "abaixo" : lido(valor) > lido(faixa.ate) ? "acima" : "dentro";
  return { medida, valor, ...(medida === "pressao" && { minima: dia?.minima }), costume: faixa, lugar, ...(parcial && { parcial }) };
}

export const faixaEscrita = (m: Medida, { de, ate }: Costume) => (escrever(m, de) === escrever(m, ate) ? escrever(m, de) : `${escrever(m, de)} a ${escrever(m, ate)}`);
const PARADO = 36 * 3_600_000;
/** O telefone parou de mandar? Uma noite sem envio é normal; mais que isso, algo desligou. */
export const parou = ({ exemplo, em, recebido, pausado }: SaudeNaTela["origem"]) => !exemplo && !pausado && recebido !== undefined && em - recebido > PARADO;
/** O que não apareceu em nenhum dos dias: o relógio não mede, ou o app não manda. */
export const nuncaVieram = (dias: DiaDeSaude[]) => ORDEM.filter((m) => dias.every((d) => d.valores[m] === undefined));

/** O que saiu do costume no dia, em frases. */
export function mudancas(resumos: Resumo[]): string[] {
  return resumos.flatMap((r) => (r.lugar && r.lugar !== "dentro"
    ? [`${MEDIDAS[r.medida].nome}${r.medida === "pressao" ? " máxima" : ""}: ${comUnidade(r.medida, r.valor!)}, ${r.lugar} do seu costume (${faixaEscrita(r.medida, r.costume!)}).`] : []));
}

/** De 3 a 6 marcas redondas que cobrem os valores. */
export function escala(menor: number, maior: number, desdeZero = false, passos = [1, 2, 5, 10]): number[] {
  const de = desdeZero ? 0 : menor, folga = maior - de || 1, base = 10 ** Math.floor(Math.log10(folga / 4));
  const passo = Math.max(1, (passos.find((p) => p * base >= folga / 4) ?? 10) * base);
  const inicio = Math.floor(de / passo) * passo, marcas = [inicio];
  while (marcas.length < 2 || marcas.at(-1)! < maior) marcas.push(marcas.at(-1)! + passo);
  return marcas;
}

// OS EXAMES DO PAINEL SAÚDE, sem tela e sem rede: o formato do arquivo e as contas em cima dele.
// Os números são os do laudo. Nada aqui diz se um valor é bom ou ruim; a referência mostrada é a que o laudo traz.

export type MedidaDeExame = "peso" | "gordura" | "adiposa" | "muscular" | "imc" | "abdominal" | "quadril";
export type Medicao = { data: string; valores: Partial<Record<MedidaDeExame, number>>; /** O que ficou em dúvida ao ler o papel. */ nota?: string };
export type Laudo = { data: string; nome: string; itens: { nome: string; valor: string; referencia?: string }[] };
/** O que /motor/exames devolve. Medições e laudos em ordem de data. */
export type Exames = { altura?: number; meta?: Partial<Record<MedidaDeExame, [de: number, ate: number]>>; retorno?: string; medicoes: Medicao[]; laudos: Laudo[] };

export const MEDIDAS_DE_EXAME: Record<MedidaDeExame, { nome: string; unidade: string }> = {
  peso: { nome: "Peso", unidade: "kg" }, gordura: { nome: "Gordura", unidade: "%" }, adiposa: { nome: "Massa de gordura", unidade: "kg" }, muscular: { nome: "Massa muscular", unidade: "kg" },
  imc: { nome: "IMC", unidade: "kg/m²" }, abdominal: { nome: "Abdômen", unidade: "cm" }, quadril: { nome: "Quadril", unidade: "cm" },
};
export const ORDEM_DOS_EXAMES = Object.keys(MEDIDAS_DE_EXAME) as MedidaDeExame[];

export const escreverExame = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
export const dataCurta = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
export type Ponto = { data: string; valor: number };
export const pontosDe = ({ medicoes }: Exames, m: MedidaDeExame): Ponto[] => medicoes.flatMap(({ data, valores }) => (valores[m] === undefined ? [] : [{ data, valor: valores[m] }]));

/** "+3,65 kg desde 22/05/26", sempre contra o exame anterior que mediu a mesma coisa. */
export function mudanca(pontos: Ponto[], m: MedidaDeExame, n = pontos.length - 1): string {
  if (n < 1) return "Primeiro exame";
  const d = Math.round((pontos[n].valor - pontos[n - 1].valor) * 100) / 100, { unidade } = MEDIDAS_DE_EXAME[m];
  return d === 0 ? `Igual a ${dataCurta(pontos[n - 1].data)}` : `${d > 0 ? "+" : "−"}${escreverExame(Math.abs(d))} ${unidade === "%" ? "pontos" : unidade} desde ${dataCurta(pontos[n - 1].data)}`;
}

/** Onde cada data cai no desenho, de 0 a 1: os exames não têm intervalos iguais, e o gráfico precisa mostrar isso. */
export function noTempo(datas: string[]): { lugares: number[]; anos: { ano: string; lugar: number }[] } {
  const t = datas.map((d) => Date.parse(d)), [de, ate] = [Math.min(...t), Math.max(...t)], lugar = (x: number) => (ate > de ? (x - de) / (ate - de) : 0.5);
  const anos: { ano: string; lugar: number }[] = [];
  for (let a = new Date(de).getUTCFullYear() + 1; Date.UTC(a, 0) <= ate; a++) anos.push({ ano: String(a), lugar: lugar(Date.UTC(a, 0)) });
  return { lugares: t.map(lugar), anos };
}

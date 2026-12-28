// O MAPA DA CORTANA: as funções, quem faz cada uma e com que cérebro. O motor conta o que existe e como está
// (motor/agentes.ts); aqui ficam os lugares no desenho e as ligações. Regras puras, sem tela e sem rede.

/** ativo: funcionando. aviso: funciona com alguma falta. parado: existe, mas não está trabalhando. */
export type Situacao = "ativo" | "aviso" | "parado";
type No = { id: string; nome: string; faz: string; situacao: Situacao; como: string };
/** O modelo de IA. `onde` diz se o que ele lê sai deste computador. */
export type Cerebro = No & { onde: "nuvem" | "aqui" };
/** agente: um modelo de linguagem, que entende e decide. voz: modelos que só ouvem ou falam. codigo: regras, sem IA. */
export type Tipo = "agente" | "voz" | "codigo";
export type Executor = No & { tipo: Tipo; cerebros: string[]; chama: string[] };
/** quem: os responsáveis, o principal primeiro. pede: a Cortana pode chamar pela conversa. aprova: espera o Aprovar. */
export type Funcao = No & { quem: string[]; cerebros?: string[]; pede?: true; aprova?: true };
export type Area = { id: string; nome: string; funcoes: Funcao[] };
export type Mapa = { cerebros: Cerebro[]; executores: Executor[]; areas: Area[] };

export const NOME_DO_TIPO: Record<Tipo, string> = { agente: "Agente", voz: "Modelo de voz", codigo: "Código, sem IA" };
export const funcoesDe = (m: Mapa) => m.areas.flatMap((a) => a.funcoes);
export const tipoDa = (m: Mapa, f: Funcao): Tipo => m.executores.find((e) => e.id === f.quem[0])?.tipo ?? "codigo";
/** Os cérebros de uma função: os dela ou, se não diz, os de quem a faz. */
export const cerebrosDa = (m: Mapa, f: Funcao) => f.cerebros ?? [...new Set(f.quem.flatMap((q) => m.executores.find((e) => e.id === q)?.cerebros ?? []))];

export type Fio = { de: string; para: string; tipo: Tipo; parado: boolean };
/** Quem está ligado a quem. */
export function fios(m: Mapa): Fio[] {
  const parado = (id: string) => [...m.cerebros, ...m.executores].find((n) => n.id === id)?.situacao === "parado";
  return [
    ...m.executores.flatMap((e) => [
      ...e.cerebros.map((c) => ({ de: c, para: e.id, tipo: e.tipo, parado: parado(e.id) || parado(c) })),
      ...e.chama.map((o) => ({ de: e.id, para: o, tipo: e.tipo, parado: parado(o) })),
    ]),
    ...funcoesDe(m).flatMap((f) => f.quem.map((q) => ({ de: q, para: f.id, tipo: m.executores.find((e) => e.id === q)?.tipo ?? "codigo", parado: f.situacao === "parado" }))),
  ];
}

/** O que acende quando um item é escolhido. */
export function acesos(m: Mapa, id: string): Set<string> {
  const f = funcoesDe(m).find((x) => x.id === id);
  if (f) return new Set([id, ...f.quem, ...cerebrosDa(m, f), ...(f.pede ? ["cortana"] : [])]);
  const e = m.executores.find((x) => x.id === id);
  if (e) return new Set([id, ...e.cerebros, ...e.chama, ...m.executores.filter((x) => x.chama.includes(id)).map((x) => x.id),
    ...funcoesDe(m).filter((x) => x.quem.includes(id)).map((x) => x.id)]);
  const donos = m.executores.filter((x) => x.cerebros.includes(id)).map((x) => x.id);
  return new Set([id, ...donos, ...funcoesDe(m).filter((x) => cerebrosDa(m, x).includes(id)).map((x) => x.id)]);
}
/** O mesmo, para um tipo inteiro: tudo o que os agentes fazem, por exemplo. */
export function acesosDoTipo(m: Mapa, tipo: Tipo): Set<string> {
  const donos = m.executores.filter((e) => e.tipo === tipo);
  return new Set([...donos.flatMap((e) => [e.id, ...e.cerebros]), ...funcoesDe(m).filter((f) => f.quem.some((q) => donos.some((e) => e.id === q))).map((f) => f.id)]);
}

/** x é a esquerda da caixa e y, o meio dela. */
export type Lugar = { x: number; y: number; largura: number; altura: number; lado?: "esquerda" | "direita" };
export type Desenho = { largura: number; altura: number; estreito: boolean; lugares: Map<string, Lugar>; titulos: { id: string; nome: string; x: number; y: number; largura: number; lado: "esquerda" | "direita" }[] };

const A_ESQUERDA = ["conversa", "dia", "sistema", "voz"];
// No meio: [posição de lado a lado, posição de cima a baixo], de 0 a 1. Quem não estiver aqui vai para o fim.
const NO_MEIO: Record<string, [number, number]> = {
  claude: [0.5, 0.035], cortana: [0.32, 0.225], pesquisa: [1, 0.15], nutricao: [1, 0.36], codigo: [0.5, 0.56], cozinheiro: [1, 0.72], gemma: [1, 0.8],
  voz: [0, 0.72], parakeet: [0, 0.8], whisper: [0, 0.86], kokoro: [0, 0.92], chamado: [0, 0.975], qwen: [1, 0.92],
};
export const ESTREITO = 640;

/** O lugar de cada caixa. Com espaço, as funções ficam dos dois lados e quem faz fica no meio;
 *  no telefone, quem faz fica à esquerda, na altura do que faz, com o cérebro escrito dentro. */
export function desenhar(m: Mapa, largura: number, altura: number, linha = 22): Desenho {
  const estreito = largura < ESTREITO, lugares: Desenho["lugares"] = new Map(), titulos: Desenho["titulos"] = [];
  const titulo = Math.round(linha * 1.35);
  const deLado = (areas: Area[], x: number, w: number, lado: "esquerda" | "direita", passo: number, comeco: number) => {
    let y = comeco;
    for (const a of areas) {
      titulos.push({ id: a.id, nome: a.nome, x, y: y + titulo / 2, largura: w, lado });
      y += titulo;
      for (const f of a.funcoes) { lugares.set(f.id, { x, y: y + passo / 2, largura: w, altura: passo - 3, lado }); y += passo; }
    }
    return y;
  };
  const precisa = (areas: Area[]) => areas.reduce((s, a) => s + titulo + a.funcoes.length * linha, 0);
  if (estreito) {
    const w = Math.round(largura * 0.52), dono = Math.round(largura * 0.335), alto = 58;
    const total = deLado(m.areas, largura - w, w, "direita", linha, 0);
    let livre = 0;
    // Cada um na altura média do que faz, sem encostar no de cima. Quem não faz nada fica no fim.
    const meio = (e: Executor) => { const ys = funcoesDe(m).filter((f) => f.quem[0] === e.id).map((f) => lugares.get(f.id)!.y); return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : total; };
    const ordem = m.executores.map((e) => ({ id: e.id, y: e.id === "cortana" ? 0 : meio(e) })).sort((a, b) => a.y - b.y);
    const soltos = m.cerebros.filter((c) => !m.executores.some((e) => e.cerebros.includes(c.id))).map((c) => ({ id: c.id, y: total }));
    for (const { id, y } of [...ordem, ...soltos]) {
      const onde = Math.max(y, livre + alto / 2);
      lugares.set(id, { x: 0, y: onde, largura: dono, altura: alto });
      livre = onde + alto / 2 + 14;
    }
    return { largura, altura: Math.max(total, livre), estreito, lugares, titulos };
  }
  const esquerda = m.areas.filter((a) => A_ESQUERDA.includes(a.id)), direita = m.areas.filter((a) => !A_ESQUERDA.includes(a.id));
  const w = Math.round(Math.min(250, Math.max(182, largura * 0.27))), total = Math.max(altura, precisa(esquerda), precisa(direita));
  for (const [areas, x, lado] of [[esquerda, 0, "esquerda"], [direita, largura - w, "direita"]] as const) {
    const passo = Math.min(34, linha + (total - precisa(areas)) / Math.max(1, areas.reduce((s, a) => s + a.funcoes.length, 0)));
    const usado = precisa(areas) + (passo - linha) * areas.reduce((s, a) => s + a.funcoes.length, 0);
    deLado(areas, x, w, lado, passo, (total - usado) / 2);
  }
  const margem = Math.min(70, Math.max(26, largura * 0.05)), de = w + margem, util = largura - 2 * de, caixa = Math.min(150, Math.max(112, util * 0.44), (util - 8) / 2);
  let sobra = 0;
  for (const n of [...m.executores, ...m.cerebros]) {
    const [fx, fy] = NO_MEIO[n.id] ?? [0.5, 0.92 - 0.07 * sobra++], bola = n.id === "cortana", cerebro = "onde" in n;
    const lw = bola ? Math.min(132, util * 0.46) : n.id === "claude" ? 170 : caixa;
    lugares.set(n.id, { x: de + (bola ? Math.max(0, Math.min((util - lw) * fx, util - caixa - 10 - lw)) : (util - lw) * fx), y: total * fy, largura: lw, altura: bola ? lw : cerebro ? 26 : 34 });
  }
  return { largura, altura: total, estreito, lugares, titulos };
}

/** A curva entre duas caixas: sai do lado de uma e chega no lado da outra; uma em cima da outra, desce reto. */
export function curva(a: Lugar, b: Lugar, altura: number): string {
  const ca = a.x + a.largura / 2, cb = b.x + b.largura / 2, n = (v: number) => Math.round(v * 10) / 10;
  if (a.x < b.x + b.largura && b.x < a.x + a.largura) {
    // Na mesma coluna, com outra caixa no caminho: contorna pela direita, para não parecer ligada a ela.
    if (a.x === b.x && Math.abs(b.y - a.y) > altura * 0.1) {
      const x1 = a.x + a.largura, x2 = b.x + b.largura, fora = Math.max(x1, x2) + 16;
      return `M${n(x1)} ${n(a.y)}C${n(fora)} ${n(a.y)} ${n(fora)} ${n(a.y)} ${n(fora)} ${n(a.y + Math.sign(b.y - a.y) * 16)}V${n(b.y - Math.sign(b.y - a.y) * 12)}Q${n(fora)} ${n(b.y)} ${n(x2)} ${n(b.y)}`;
    }
    const desce = b.y > a.y, y1 = a.y + (desce ? 1 : -1) * a.altura / 2, y2 = b.y - (desce ? 1 : -1) * b.altura / 2, meio = (y1 + y2) / 2;
    return `M${n(ca)} ${n(y1)}C${n(ca)} ${n(meio)} ${n(cb)} ${n(meio)} ${n(cb)} ${n(y2)}`;
  }
  const vai = cb > ca, x1 = vai ? a.x + a.largura : a.x, x2 = vai ? b.x : b.x + b.largura, meio = (x1 + x2) / 2;
  return `M${n(x1)} ${n(a.y)}C${n(meio)} ${n(a.y)} ${n(meio)} ${n(b.y)} ${n(x2)} ${n(b.y)}`;
}

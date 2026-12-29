// O MAPA DA CORTANA: as funções, quem faz cada uma e com que cérebro. O motor conta o que existe e como está
// (motor/agentes.ts); aqui ficam os lugares no desenho, as ligações e a câmera. Regras puras, sem tela e sem rede.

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
/** Quem está ligado a quem, sem repetir pelos setores. */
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

// O DESENHO: a Cortana no centro e um setor em fatia para cada área. Do centro para fora, em anéis: quem trabalha no
// setor, as funções e os modelos locais. Tudo em medidas próprias; a tela só anda e aproxima (Camera).

/** No desenho, um agente aparece em cada setor em que trabalha: `id` é o lugar e `item`, o que ele é no mapa. x e y são o meio. */
export type No2D = { id: string; item: string; especie: "centro" | "quem" | "funcao" | "cerebro"; setor?: string; x: number; y: number; largura: number; altura: number };
export type Setor = { id: string; nome: string; de: number; ate: number; meio: { x: number; y: number }; fundo: string; borda: string; arco: number };
export type Ligacao = Fio & { d: string; /** longe: atravessa setores; só aparece acesa. */ longe?: true };
export type Desenho = { raio: number; nos: No2D[]; setores: Setor[]; ligacoes: Ligacao[] };

const PASSO = 130; // Entre dois meios. Uma função tem 118 por 48: a esta distância, em qualquer direção, nada se encosta.
const MEDIDA = { centro: [180, 180], quem: [104, 104], codigo: [104, 58], funcao: [118, 48], cerebro: [118, 30] } as const;
const TOPO = -Math.PI / 2;
const n1 = (v: number) => Math.round(v * 10) / 10;
const ponto = (r: number, a: number) => ({ x: r * Math.cos(a), y: r * Math.sin(a) });
/** Um arco, no sentido do relógio ou ao contrário, para continuar um caminho já começado. */
const arco = (r: number, de: number, ate: number) => { const p = ponto(r, ate); return `A${n1(r)} ${n1(r)} 0 ${Math.abs(ate - de) > Math.PI ? 1 : 0} ${ate > de ? 1 : 0} ${n1(p.x)} ${n1(p.y)}`; };
const comeco = (r: number, a: number) => { const p = ponto(r, a); return `M${n1(p.x)} ${n1(p.y)}`; };

/** Quantos cabem lado a lado em um anel, com meia distância livre até cada divisa. */
const cabem = (r: number, abertura: number) => Math.floor(abertura / (2 * Math.asin(PASSO / 2 / r)) + 1e-9);
/** Em que anel fica cada um: quem trabalha primeiro, e as funções a partir do anel seguinte. Vazio: não coube. */
function aneis(quem: number, resto: number, raios: number[], abertura: number): number[][] | undefined {
  const usados: number[][] = raios.map(() => [0, 0]);
  let anel = 0;
  for (const [i, total] of [quem, resto].entries()) {
    let falta = total;
    while (falta > 0) {
      if (anel >= raios.length) return undefined;
      const aqui = Math.min(falta, cabem(raios[anel], abertura));
      usados[anel++][i] = aqui;
      falta -= aqui;
    }
  }
  return usados;
}

export function desenhar(m: Mapa): Desenho {
  const centro = m.executores.find((e) => e.id === "cortana") ?? m.executores[0];
  const usadoPor = (c: string) => m.areas.find((a) => a.funcoes.some((f) => cerebrosDa(m, f).includes(c)))?.id;
  const ultimo = m.areas.find((a) => a.id === "sistema")?.id ?? m.areas.at(-1)?.id; // o que ainda não tem função fica no Sistema
  const partes = m.areas.map((a) => ({
    area: a,
    quem: m.executores.filter((e) => a.funcoes.some((f) => f.quem.includes(e.id)) || (a.id === ultimo && e !== centro && !funcoesDe(m).some((f) => f.quem.includes(e.id)))),
    cerebros: m.cerebros.filter((c) => c.onde === "aqui" && (usadoPor(c.id) ?? ultimo) === a.id),
  }));
  // A menor abertura de cada setor; se a soma passar da volta inteira, os anéis crescem.
  let raios: number[] = [], minimos: number[] = [];
  for (let base = 240; ; base += 10) {
    raios = [0, 1, 2, 3].map((i) => base + i * PASSO);
    minimos = partes.map((p) => { let a = 0.4; while (a < 6 && !aneis(p.quem.length, p.area.funcoes.length + p.cerebros.length, raios, a)) a += 0.01; return a; });
    if (minimos.reduce((s, a) => s + a, 0) <= 2 * Math.PI || base > 4000) break;
  }
  const folga = (2 * Math.PI) / minimos.reduce((s, a) => s + a, 0), raio = raios[3] + 78, dentro = raios[0] - 66;
  const nos: No2D[] = [{ id: centro.id, item: centro.id, especie: "centro", x: 0, y: 0, largura: MEDIDA.centro[0], altura: MEDIDA.centro[1] }];
  const nuvem = m.cerebros.filter((c) => c.onde === "nuvem");
  nuvem.forEach((c, i) => nos.push({ id: c.id, item: c.id, especie: "cerebro", x: 0, y: (i % 2 ? -1 : 1) * (118 + 34 * Math.floor(i / 2)), largura: 136, altura: 28 }));
  const setores: Setor[] = [];
  let angulo = TOPO - (minimos[0] ?? 0) * folga / 2; // o primeiro setor fica no alto
  for (const [i, p] of partes.entries()) {
    const abertura = minimos[i] * folga, de = angulo, meio = de + abertura / 2;
    angulo += abertura;
    const lugares = aneis(p.quem.length, p.area.funcoes.length + p.cerebros.length, raios, abertura)!;
    const fila = [...p.quem.map((e) => ({ id: `${e.id}@${p.area.id}`, item: e.id, especie: "quem" as const, medida: e.tipo === "agente" ? MEDIDA.quem : MEDIDA.codigo })),
      ...p.area.funcoes.map((f) => ({ id: f.id, item: f.id, especie: "funcao" as const, medida: MEDIDA.funcao })),
      ...p.cerebros.map((c) => ({ id: c.id, item: c.id, especie: "cerebro" as const, medida: MEDIDA.cerebro }))];
    for (const [k, [a, b]] of lugares.entries()) {
      const quantos = a + b;
      for (let j = 0; j < quantos; j++) {
        const { medida, ...no } = fila.shift()!, onde = ponto(raios[k], de + (abertura * (j + 0.5)) / quantos);
        nos.push({ ...no, setor: p.area.id, x: onde.x, y: onde.y, largura: medida[0], altura: medida[1] });
      }
    }
    // O fundo da fatia, com um vão reto entre vizinhas, e o arco em que o nome é escrito: embaixo ele vira, para não ficar de cabeça para baixo.
    const vf = 5 / raio, vd = 5 / dentro, embaixo = Math.sin(meio) > 0.05, letra = raio + (embaixo ? 44 : 16);
    setores.push({
      id: p.area.id, nome: p.area.nome, de, ate: angulo, meio: ponto((dentro + raio) / 2, meio), arco: abertura * letra,
      fundo: `${comeco(dentro, de + vd)}L${comeco(raio, de + vf).slice(1)}${arco(raio, de + vf, angulo - vf)}L${comeco(dentro, angulo - vd).slice(1)}${arco(dentro, angulo - vd, de + vd)}Z`,
      borda: embaixo ? comeco(letra, angulo) + arco(letra, angulo, de) : comeco(letra, de) + arco(letra, de, angulo),
    });
  }
  // As ligações. Dentro do setor, de quem faz para a função; do centro, para quem a Cortana chama.
  const no = (id: string) => nos.find((x) => x.id === id), lugaresDe = (item: string) => nos.filter((x) => x.item === item && x.especie !== "centro");
  const pe = (x: No2D) => (x.especie === "funcao" ? { x: x.x, y: x.y - x.altura / 2 + 10 } : x); // na função, a linha chega ao ponto, e não ao nome
  const reta = (de: No2D, para: No2D) => {
    const a = pe(de), b = pe(para);
    const ra = Math.hypot(a.x, a.y), rb = Math.hypot(b.x, b.y), meio = (ra + rb) / 2, ca = ra ? meio / ra : 0, cb = rb ? meio / rb : 0;
    return ra < 1 || rb < 1 ? `M${n1(a.x)} ${n1(a.y)}L${n1(b.x)} ${n1(b.y)}` : `M${n1(a.x)} ${n1(a.y)}C${n1(a.x * ca)} ${n1(a.y * ca)} ${n1(b.x * cb)} ${n1(b.y * cb)} ${n1(b.x)} ${n1(b.y)}`;
  };
  const executor = (id: string) => m.executores.find((e) => e.id === id), ligacoes: Ligacao[] = [], meioDoMapa = nos[0];
  const ligar = (a: No2D | undefined, b: No2D | undefined, tipo: Tipo, parado: boolean, longe?: true) => { if (a && b) ligacoes.push({ de: a.id, para: b.id, tipo, parado, d: reta(a, b), ...(longe && { longe }) }); };
  for (const x of nos.filter((q) => q.especie === "quem")) {
    const e = executor(x.item)!;
    if (e === centro || centro.chama.includes(e.id)) ligar(meioDoMapa, x, "agente", e.situacao === "parado");
    for (const c of e.cerebros) if (e !== centro && m.cerebros.find((y) => y.id === c)?.onde === "nuvem") ligar(no(c), x, e.tipo, e.situacao === "parado", true);
  }
  for (const a of m.areas) for (const f of a.funcoes) {
    for (const q of f.quem) ligar(no(`${q}@${a.id}`), no(f.id), executor(q)?.tipo ?? "codigo", f.situacao === "parado");
    for (const c of cerebrosDa(m, f)) if (m.cerebros.find((y) => y.id === c)?.onde === "aqui") for (const y of lugaresDe(c)) ligar(no(f.id), y, "voz", f.situacao === "parado", y.setor === a.id ? undefined : true);
  }
  return { raio, nos, setores, ligacoes };
}

/** O que acende, no desenho, quando um lugar é escolhido. */
export function acesos(m: Mapa, d: Desenho, id: string): Set<string> {
  const luz = new Set([id]), no = d.nos.find((x) => x.id === id), centro = d.nos[0].id;
  if (!no) return luz;
  const funcao = (f: Funcao, setor?: string) => {
    luz.add(f.id);
    for (const q of f.quem) luz.add(`${q}@${setor}`);
    for (const c of cerebrosDa(m, f)) luz.add(c);
    if (f.pede || f.quem.includes(centro)) luz.add(centro);
  };
  const executor = (item: string) => m.executores.find((e) => e.id === item);
  if (no.especie === "funcao") { funcao(funcoesDe(m).find((f) => f.id === id)!, no.setor); return luz; }
  if (no.especie === "cerebro") {
    for (const x of d.nos) if ((x.especie === "quem" || x.especie === "centro") && executor(x.item)?.cerebros.includes(id)) luz.add(x.id);
    for (const f of funcoesDe(m)) if (cerebrosDa(m, f).includes(id)) luz.add(f.id);
    return luz;
  }
  const e = executor(no.item)!;
  for (const c of e.cerebros) luz.add(c);
  for (const a of m.areas) if (no.especie === "centro" || a.id === no.setor) for (const f of a.funcoes) if (f.quem.includes(e.id)) luz.add(f.id);
  if (no.especie === "centro") { for (const l of d.ligacoes) if (l.de === id) luz.add(l.para); }
  else if (d.ligacoes.some((l) => l.de === centro && l.para === id)) luz.add(centro);
  return luz;
}
/** O mesmo, para um tipo inteiro: tudo o que os agentes fazem, por exemplo. */
export function acesosDoTipo(m: Mapa, d: Desenho, tipo: Tipo): Set<string> {
  const donos = m.executores.filter((e) => e.tipo === tipo);
  return new Set([...d.nos.filter((x) => donos.some((e) => e.id === x.item)).map((x) => x.id), ...donos.flatMap((e) => e.cerebros),
    ...funcoesDe(m).filter((f) => f.quem.some((q) => donos.some((e) => e.id === q))).map((f) => f.id)]);
}

/** Onde a tela está no desenho: o ponto que fica no meio dela e o tamanho. */
export type Camera = { x: number; y: number; escala: number };
type Tela = { largura: number; altura: number };
export const MAIOR = 2.2;
/** O tamanho em que o desenho inteiro cabe. */
export const inteiro = (d: Desenho, t: Tela): Camera => ({ x: 0, y: 0, escala: Math.min(t.largura, t.altura) / (2 * (d.raio + 62)) });
/** Sem sair do desenho nem passar dos tamanhos. */
export function dentroDoMapa(c: Camera, d: Desenho, t: Tela): Camera {
  const menor = inteiro(d, t).escala, prender = (v: number) => Math.max(-d.raio, Math.min(d.raio, v));
  return { x: prender(c.x), y: prender(c.y), escala: Math.max(menor, Math.min(MAIOR, c.escala)) };
}
/** Aproxima ou afasta sem tirar do lugar o ponto que está sob o dedo ou o mouse (px, py: a partir do meio da tela). */
export function aproximar(c: Camera, vezes: number, px: number, py: number, d: Desenho, t: Tela): Camera {
  const escala = dentroDoMapa({ ...c, escala: c.escala * vezes }, d, t).escala;
  return dentroDoMapa({ x: c.x + px / c.escala - px / escala, y: c.y + py / c.escala - py / escala, escala }, d, t);
}
/** Um setor na tela: inteiro, se couber em um tamanho que se leia; senão, no meio, e o resto se vê arrastando. */
export function noSetor(d: Desenho, id: string, t: Tela): Camera {
  const dele = d.nos.filter((n) => n.setor === id);
  if (!dele.length) return inteiro(d, t);
  const x1 = Math.min(...dele.map((n) => n.x - n.largura / 2)), x2 = Math.max(...dele.map((n) => n.x + n.largura / 2)), y1 = Math.min(...dele.map((n) => n.y - n.altura / 2)), y2 = Math.max(...dele.map((n) => n.y + n.altura / 2));
  return dentroDoMapa({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, escala: Math.max(0.72, Math.min(1.3, t.largura / (x2 - x1 + 40), t.altura / (y2 - y1 + 40))) }, d, t);
}

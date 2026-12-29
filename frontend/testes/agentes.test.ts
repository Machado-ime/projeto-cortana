import { expect, test } from "vitest";
import { montarMapa } from "../../motor/agentes";
import { acesos, acesosDoTipo, aproximar, cerebrosDa, dentroDoMapa, desenhar, fios, funcoesDe, inteiro, MAIOR, noSetor, type Desenho, type Mapa } from "../src/motor/agentes";

const MAPA: Mapa = montarMapa({
  modelo: "claude-sonnet-5-5", modeloDaNutricao: "claude-sonnet-5-5", gmail: true, agendaComEscrita: true, nutricao: true, openproject: "ligado",
  saudeNaTela: true, saudeDeExemplo: false, exames: false, relogioLigado: true, relogioPausado: false, aparelhos: 1, voz: { parakeet: true, whisper: true, fala: "dora", falaInstalada: true, chamado: true }, qwen: true,
});
const D = desenhar(MAPA);
const NOVO: Mapa = {
  cerebros: [...MAPA.cerebros, { ...MAPA.cerebros[0], id: "novo", nome: "Novo" }], executores: [...MAPA.executores, { ...MAPA.executores[1], id: "agente-novo", cerebros: ["novo"] }],
  areas: MAPA.areas.map((a) => (a.id === "saude" ? { ...a, funcoes: [...a.funcoes, ...Array.from({ length: 9 }, (_, i) => ({ ...a.funcoes[0], id: `nova${i}` }))] } : a)),
};

function semEncostar(d: Desenho) {
  for (const [i, a] of d.nos.entries()) {
    expect(Math.hypot(a.x, a.y) + 60, a.id).toBeLessThan(d.raio);
    for (const b of d.nos.slice(i + 1)) expect(Math.abs(a.x - b.x) < (a.largura + b.largura) / 2 && Math.abs(a.y - b.y) < (a.altura + b.altura) / 2, `${a.id} e ${b.id}`).toBe(false);
  }
}

test("a Cortana fica no centro, tudo tem lugar e nada encosta em nada", () => {
  expect([D.nos[0].id, D.nos[0].x, D.nos[0].y]).toEqual(["cortana", 0, 0]);
  const itens = new Set(D.nos.map((n) => n.item));
  for (const n of [...MAPA.executores, ...MAPA.cerebros, ...funcoesDe(MAPA)]) expect(itens.has(n.id), n.id).toBe(true);
  expect(new Set(D.nos.map((n) => n.id)).size).toBe(D.nos.length);
  semEncostar(D);
});

test("cada setor é uma fatia, e o que é dele fica dentro dela", () => {
  expect(D.setores.map((s) => s.id)).toEqual(MAPA.areas.map((a) => a.id));
  expect(D.setores.reduce((s, x) => s + x.ate - x.de, 0)).toBeCloseTo(2 * Math.PI);
  for (const n of D.nos) {
    if (!n.setor) continue;
    const s = D.setores.find((x) => x.id === n.setor)!, volta = 2 * Math.PI, angulo = (((Math.atan2(n.y, n.x) - s.de) % volta) + volta) % volta;
    expect(angulo > 0 && angulo < s.ate - s.de, n.id).toBe(true);
  }
});

test("função e agente novos também ganham lugar, sem encostar", () => {
  const d = desenhar(NOVO);
  for (const id of ["agente-novo", "novo", "nova8"]) expect(d.nos.some((n) => n.item === id), id).toBe(true);
  semEncostar(d);
});

test("o agente aparece em cada setor em que trabalha, e o código, só no seu", () => {
  const setores = (item: string) => D.nos.filter((n) => n.item === item && n.especie === "quem").map((n) => n.setor);
  expect(setores("cortana")).toEqual(["conversa", "dia", "internet", "agenda"]);
  expect([setores("pesquisa"), setores("nutricao"), setores("codigo-agenda")]).toEqual([["internet"], ["nutricao"], ["agenda"]]);
  const ids = new Set(D.nos.map((n) => n.id));
  for (const l of D.ligacoes) expect(ids.has(l.de) && ids.has(l.para), `${l.de} -> ${l.para}`).toBe(true);
});

test("escolher acende só o que está ligado", () => {
  const luz = (id: string) => [...acesos(MAPA, D, id)].sort();
  expect(luz("pesquisar")).toEqual(["claude", "cortana", "pesquisa@internet", "pesquisar"]);
  expect(luz("transcrever")).toEqual(["parakeet", "transcrever", "voz@voz", "whisper"]);
  expect(luz("qwen")).toEqual(["qwen"]);
  expect(luz("codigo-saude@saude")).toEqual(["codigo-saude@saude", "relogio", "sinais"]);
  expect(acesos(MAPA, D, "cortana@dia").has("plano")).toBe(true);
  expect(acesos(MAPA, D, "cortana@dia").has("emails")).toBe(false);
  expect(acesos(MAPA, D, "cortana").has("emails")).toBe(true);
  expect(acesos(MAPA, D, "claude").has("fichas")).toBe(true);
  expect(acesosDoTipo(MAPA, D, "codigo").has("fichas")).toBe(false);
  expect(acesosDoTipo(MAPA, D, "agente").has("cortana@agenda")).toBe(true);
  expect(cerebrosDa(MAPA, funcoesDe(MAPA).find((f) => f.id === "lista")!)).toEqual([]);
  expect(fios(MAPA).find((f) => f.para === "exames")?.parado).toBe(true);
});

test("a câmera: aproxima sob o mouse, não some com o desenho e enquadra o setor", () => {
  for (const t of [{ largura: 360, altura: 520 }, { largura: 1100, altura: 640 }]) {
    const c = inteiro(D, t), perto = aproximar(c, 2, 100, -50, D, t);
    expect(c.x + 100 / c.escala).toBeCloseTo(perto.x + 100 / perto.escala);
    expect(c.y - 50 / c.escala).toBeCloseTo(perto.y - 50 / perto.escala);
    expect(aproximar(c, 0.1, 0, 0, D, t).escala).toBe(c.escala);
    expect(aproximar(c, 99, 0, 0, D, t).escala).toBe(MAIOR);
    expect(dentroDoMapa({ x: 1e6, y: -1e6, escala: 1 }, D, t)).toEqual({ x: D.raio, y: -D.raio, escala: 1 });
    for (const s of D.setores) {
      const v = noSetor(D, s.id, t);
      expect(v.escala).toBeGreaterThanOrEqual(0.72); // o nome das funções precisa ser lido
      if (t.largura > 1000) for (const n of D.nos.filter((x) => x.setor === s.id)) expect(Math.abs(n.x - v.x) * v.escala <= t.largura / 2 && Math.abs(n.y - v.y) * v.escala <= t.altura / 2, `${n.id} em ${t.largura}`).toBe(true);
    }
  }
});

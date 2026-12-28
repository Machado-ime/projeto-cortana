import { expect, test } from "vitest";
import { montarMapa } from "../../motor/agentes";
import { acesos, acesosDoTipo, cerebrosDa, desenhar, fios, funcoesDe, type Mapa } from "../src/motor/agentes";

const MAPA: Mapa = montarMapa({
  modelo: "claude-sonnet-5-5", modeloDaNutricao: "claude-sonnet-5-5", gmail: true, agendaComEscrita: true, nutricao: { modelo: "gemma4:e2b", instalado: true, liberada: false }, openproject: "ligado",
  saudeDeExemplo: false, exames: true, relogioLigado: true, aparelhos: 1, voz: { parakeet: true, whisper: true, fala: "dora", falaInstalada: true, chamado: true }, qwen: true,
});

test("em qualquer largura, tudo tem lugar, cabe na tela e nada fica em cima de nada", () => {
  for (const [largura, altura, linha] of [[312, 500, 38], [360, 640, 38], [560, 500, 22], [645, 430, 22], [674, 480, 22], [900, 700, 22], [1062, 760, 22], [1700, 1100, 22]]) {
    const d = desenhar(MAPA, largura, altura, linha), caixas = [...d.lugares];
    for (const n of [...MAPA.executores, ...funcoesDe(MAPA), ...(d.estreito ? [] : MAPA.cerebros)]) expect(d.lugares.has(n.id), `${n.id} em ${largura}`).toBe(true);
    for (const [id, l] of caixas) {
      expect(l.x >= -0.5 && l.x + l.largura <= largura + 0.5 && l.y - l.altura / 2 >= -0.5 && l.y + l.altura / 2 <= d.altura + 0.5, `${id} fora em ${largura}`).toBe(true);
      for (const [outro, o] of caixas) if (outro > id) expect(l.x < o.x + o.largura && o.x < l.x + l.largura && Math.abs(l.y - o.y) < (l.altura + o.altura) / 2 - 0.5, `${id} e ${outro} em ${largura}`).toBe(false);
    }
  }
});

test("um agente ou um cérebro que o desenho não conhece também ganha lugar", () => {
  const novo: Mapa = { ...MAPA, cerebros: [...MAPA.cerebros, { ...MAPA.cerebros[0], id: "novo", nome: "Novo" }], executores: [...MAPA.executores, { ...MAPA.executores[1], id: "agente-novo", cerebros: ["novo"] }] };
  for (const largura of [360, 900]) expect(desenhar(novo, largura, 700).lugares.has("agente-novo")).toBe(true);
});

test("escolher acende só o que está ligado", () => {
  expect([...acesos(MAPA, "pesquisar")].sort()).toEqual(["claude", "cortana", "pesquisa", "pesquisar"]);
  expect([...acesos(MAPA, "transcrever")].sort()).toEqual(["parakeet", "transcrever", "voz", "whisper"]);
  expect([...acesos(MAPA, "qwen")]).toEqual(["qwen"]);
  expect(acesos(MAPA, "claude").has("fichas")).toBe(true);
  expect(acesosDoTipo(MAPA, "codigo").has("fichas")).toBe(false);
  expect(cerebrosDa(MAPA, funcoesDe(MAPA).find((f) => f.id === "lista")!)).toEqual([]);
  expect(fios(MAPA).find((f) => f.para === "sugestoes")?.parado).toBe(true);
});

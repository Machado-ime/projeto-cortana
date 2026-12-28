import { expect, test } from "vitest";
import { escreverExame, mudanca, noTempo, pontosDe, type Exames } from "../src/motor/exames";

// Números inventados. Nunca ponha aqui um exame de verdade.
const E: Exames = { laudos: [], medicoes: [{ data: "2030-01-01", valores: { peso: 60, gordura: 20 } }, { data: "2030-07-02", valores: { peso: 60 } }, { data: "2032-01-01", valores: { peso: 58.25, gordura: 21.5 } }] };

test("compara com o exame anterior que mediu a mesma coisa", () => {
  const peso = pontosDe(E, "peso"), gordura = pontosDe(E, "gordura");
  expect([mudanca(peso, "peso", 0), mudanca(peso, "peso", 1), mudanca(peso, "peso")]).toEqual(["Primeiro exame", "Igual a 01/01/30", "−1,75 kg desde 02/07/30"]);
  expect(mudanca(gordura, "gordura")).toBe("+1,5 pontos desde 01/01/30");
  expect([escreverExame(60), escreverExame(58.25)]).toEqual(["60,0", "58,25"]);
});

test("o gráfico respeita o tempo entre os exames", () => {
  const { lugares, anos } = noTempo(["2030-01-01", "2030-07-02", "2032-01-01"]);
  expect(lugares.map((l) => Math.round(l * 100))).toEqual([0, 25, 100]);
  expect(anos).toEqual([{ ano: "2031", lugar: 0.5 }, { ano: "2032", lugar: 1 }]);
  expect(noTempo(["2030-01-01"]).lugares).toEqual([0.5]);
});

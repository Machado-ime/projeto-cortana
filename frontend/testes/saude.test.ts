import { expect, test } from "vitest";
import { comandoDaTela } from "../src/motor/comandos";
import { SAUDE_NA_TELA, costume, escala, escrever, mudancas, nuncaVieram, ORDEM, parou, resumir, type DiaDeSaude } from "../src/motor/saude";
import { maisDias } from "../src/motor/tarefas";

/** Dias seguidos até 2026-12-27; `undefined` é um dia sem medida. */
const serie = (valores: (number | undefined)[], medida: "repouso" | "passos" | "pressao" = "repouso"): DiaDeSaude[] => valores.map((v, i) => (
  { data: maisDias("2026-12-27", i + 1 - valores.length), valores: v === undefined ? {} : { [medida]: v }, batimentos: [], treinos: [] }));
const HOJE = "2026-12-27";

test("o costume vem só dos 28 dias anteriores, e com menos de 7 medidas não existe", () => {
  expect(costume(serie([60, 60, 60, 60, 60, 60, 90]), "repouso", HOJE)).toBeUndefined();
  expect(costume(serie([60, 60, 60, 60, 60, 60, 60, 90]), "repouso", HOJE)).toEqual({ de: 60, ate: 60 }); // o próprio dia fica fora da conta
  expect(costume(serie([200, ...Array(28).fill(60), 61]), "repouso", HOJE)).toEqual({ de: 60, ate: 60 }); // o de 29 dias atrás também
  expect(costume(serie([60, undefined, 60, 60, undefined, 60, 60, 60, 61]), "repouso", HOJE)?.ate).toBeUndefined(); // buraco não vale zero
});

test("compara o valor como ele aparece, e sem medida não há comparação", () => {
  const base = [55, 56, 57, 58, 59, 60, 61, 58];
  expect(resumir(serie([...base, 66]), "repouso", HOJE).lugar).toBe("acima");
  expect(resumir(serie([...base, 48]), "repouso", HOJE).lugar).toBe("abaixo");
  expect(resumir(serie([...base, 58]), "repouso", HOJE).lugar).toBe("dentro");
  expect(resumir(serie([...Array(8).fill(61), 61.4]), "repouso", HOJE).lugar).toBe("dentro");
  const sem = resumir(serie([...base, undefined]), "repouso", HOJE);
  expect([sem.valor, sem.lugar, mudancas([sem])]).toEqual([undefined, undefined, []]);
});

test("os passos de hoje ainda não acabaram: não são comparados; os de ontem são", () => {
  const dias = serie([8000, 8000, 8000, 8000, 8000, 8000, 8000, 3000, 900], "passos");
  expect(resumir(dias, "passos", HOJE)).toMatchObject({ valor: 900, parcial: true, lugar: undefined });
  expect(resumir(dias, "passos", maisDias(HOJE, -1)).lugar).toBe("abaixo");
});

test("a frase diz o valor e o costume, sem dizer se é bom ou ruim", () => {
  expect(mudancas([resumir(serie([58, 58, 58, 58, 58, 58, 58, 66]), "repouso", HOJE)])).toEqual(["Batimento em repouso: 66 bpm, acima do seu costume (58)."]);
  expect([escrever("sono", 452), escrever("pressao", 118, 76), escrever("peso", 75), escrever("passos", 8420)]).toEqual(["7 h 32 min", "118/76", "75,0", "8.420"]);
});

test("a escala é redonda, cobre os valores e não quebra com um valor só", () => {
  for (const [menor, maior] of [[52, 68], [0.2, 9000], [95, 95], [74.6, 76.1], [0, 3]]) {
    const m = escala(menor, maior);
    expect(m[0]).toBeLessThanOrEqual(menor); expect(m.at(-1)!).toBeGreaterThanOrEqual(maior); expect(m.length).toBeGreaterThan(1); expect(m.length).toBeLessThan(8);
  }
  expect(escala(5000, 12000, true)[0]).toBe(0);
});

test("diz quando o telefone parou de mandar e o que nunca chegou", () => {
  const em = Date.parse("2026-12-27T14:00"), ha = (horas: number, exemplo = false) => parou({ nome: "x", exemplo, em, recebido: em - horas * 3_600_000 });
  expect([ha(12), ha(37), ha(37, true), parou({ nome: "x", exemplo: false, em })]).toEqual([false, true, false, false]);
  expect(nuncaVieram(serie([60, undefined]))).toEqual(ORDEM.filter((m) => m !== "repouso"));
});

test("com o painel desligado, a frase não abre nada; ligado, abre; e uma pergunta de saúde continua indo para ela", () => {
  for (const f of ["abre a saúde", "Cortana, abre os sinais vitais"]) expect(comandoDaTela(f)).toEqual(SAUDE_NA_TELA ? { faz: "abrir", destino: "saude" } : undefined);
  expect(comandoDaTela("fecha a saúde")).toEqual(SAUDE_NA_TELA ? { faz: "fechar" } : undefined);
  expect(comandoDaTela("como está a minha saúde")).toBeUndefined();
});

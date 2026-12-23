// Testes sem IA e sem internet, com compromissos inventados.
import assert from "node:assert/strict";
import { test } from "node:test";
import { acharConflitos, emTexto, ferramentasDeCompromissos, prepararCompromisso, type Compromisso, type Marcado } from "../compromissos.ts";

const AGORA = new Date(2026, 11, 22, 15, 0);
const marcado = (dia: string, inicio: string | null, fim: string | null, titulo: string, livre = false, lugar = ""): Marcado => ({ dia, inicio, fim, titulo, lugar, livre });
const AGENDA = [
  marcado("2026-12-23", null, null, "Feriado inventado", true),
  marcado("2026-12-23", "14:00", "15:30", "Banca do Otávio", false, "Sala 12"),
  marcado("2026-12-23", "16:00", "16:00", "Ligar para a oficina"),
  marcado("2026-12-26", "20:00", "24:00", "Jantar"),
  marcado("2026-12-27", null, null, "Congresso"),
  marcado("2027-01-02", "00:00", "02:00", "Festa inventada"),
];
const lerMes = async () => JSON.stringify(AGENDA);
const preparar = (titulo: string, inicio: string, fim: string, local?: string, ler = lerMes) => prepararCompromisso({ titulo, inicio, fim, local }, ler, AGORA);
const datas = (c: Compromisso) => new URL(c.link).searchParams.get("dates");

test("o link leva título, horário, fuso e local, com acentos e símbolos", async () => {
  const c = await preparar("Orientação & café #2\n+1", "28/12/2026 09:30", "28/12/2026 10:30", "Praça São João, 5");
  const u = new URL(c.link);
  assert.equal(u.origin + u.pathname, "https://calendar.google.com/calendar/render");
  assert.deepEqual(Object.fromEntries(u.searchParams), { action: "TEMPLATE", text: "Orientação & café #2 +1", dates: "20261228T093000/20261228T103000",
    ctz: Intl.DateTimeFormat().resolvedOptions().timeZone, location: "Praça São João, 5" });
  assert.deepEqual([c.quando, c.conflitos, c.conferido], ["seg 28/12/2026, das 09:30 às 10:30", [], true]);
});

test("texto do usuário não acrescenta parâmetros ao link", async () => {
  const u = new URL((await preparar("x&add=alguem@exemplo.com&dates=1/2", "28/12/2026 09:00", "28/12/2026 10:00")).link);
  assert.deepEqual([u.searchParams.has("add"), u.searchParams.getAll("dates").length], [false, 1]);
});

test("dia inteiro, vários dias, meia-noite e virada do ano", async () => {
  const um = await preparar("A", "28/12/2026", "28/12/2026");
  assert.deepEqual([datas(um), um.quando], ["20261228/20261229", "seg 28/12/2026, dia inteiro"]);
  assert.equal(datas(await preparar("B", "30/12/2026", "02/01/2027")), "20261230/20270103");
  const virada = await preparar("C", "31/12/2026 22:00", "01/01/2027 00:00");
  assert.deepEqual([datas(virada), virada.quando], ["20261231T220000/20270101T000000", "qui 31/12/2026 22:00 até sex 01/01/2027 00:00"]);
});

const em = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m);

test("conflitos: só o que se sobrepõe, encostar não conta", () => {
  const conflitos = (de: Date, ate: Date) => acharConflitos(AGENDA, de, ate).conflitos;
  assert.deepEqual(conflitos(em(23, 15, 0), em(23, 16, 0)), ["QUA 23/12, 14:00-15:30: Banca do Otávio  [Sala 12]"]);
  assert.deepEqual(conflitos(em(23, 13, 0), em(23, 14, 0)), []);
  assert.deepEqual(conflitos(em(23, 15, 30), em(23, 16, 1)), ["QUA 23/12, 16:00: Ligar para a oficina"]);
  assert.equal(conflitos(new Date(2027, 0, 1, 23, 0), new Date(2027, 0, 2, 1, 0)).length, 1);
  assert.deepEqual(acharConflitos([], em(23, 9, 0), em(23, 10, 0)), { conflitos: [], livres: [] });
});

test("o que termina à meia-noite conflita até a meia-noite", () => {
  const jantar = ["SÁB 26/12, 20:00-24:00: Jantar"];
  assert.deepEqual(acharConflitos(AGENDA, em(26, 23, 0), em(26, 23, 30)).conflitos, jantar);
  assert.deepEqual(acharConflitos(AGENDA, em(26, 19, 0), em(26, 20, 0)).conflitos, []);
  assert.deepEqual(acharConflitos(AGENDA, em(26, 22, 0), em(27, 0, 0)).conflitos, jantar);
});

test("o que está marcado como livre aparece, mas não é conflito", async () => {
  assert.deepEqual(acharConflitos(AGENDA, em(23, 9, 0), em(23, 10, 0)), { conflitos: [], livres: ["QUA 23/12, dia todo: Feriado inventado"] });
  assert.deepEqual(acharConflitos(AGENDA, em(27, 9, 0), em(27, 10, 0)).conflitos, ["DOM 27/12, dia todo: Congresso"]);
  assert.match(emTexto(await preparar("A", "23/12/2026 09:00", "23/12/2026 10:00")), /Marcado como livre, não é conflito: QUA 23\/12, dia todo: Feriado/);
});

test("sem ler a agenda inteira, diz que não conferiu", async () => {
  const caiu = await preparar("A", "28/12/2026 09:00", "28/12/2026 10:00", "", async () => { throw new Error("fora do ar"); });
  const longe = await preparar("A", "22/01/2027 09:00", "22/01/2027 10:00");
  const parte = await preparar("A", "20/01/2027", "25/01/2027");
  const pulou = await preparar("A", "23/12/2026 14:00", "23/12/2026 15:00", "", async () => `${await lerMes()}\nAviso: pulei um compromisso que não consegui entender.`);
  assert.equal(pulou.conflitos.length, 1); // o que foi lido continua valendo
  const estranho = await preparar("A", "23/12/2026 14:00", "23/12/2026 15:00", "", async () => "(sem saída)");
  for (const c of [caiu, longe, parte, pulou, estranho]) { assert.equal(c.conferido, false); assert.match(emTexto(c), /não conferidos/); }
  assert.equal((await preparar("A", "21/01/2027 22:00", "22/01/2027 00:00")).conferido, true); // o último dia lido
});

test("datas ruins são recusadas", async () => {
  for (const [i, f] of [["28/12/2026 10:00", "28/12/2026 10:00"], ["28/12/2026 10:00", "28/12/2026"], ["22/12/2026 14:00", "22/12/2026 16:00"], ["31/02/2027 10:00", "31/02/2027 11:00"],
    ["amanhã", "amanhã"], ["28/12/2026 25:00", "28/12/2026 26:00"], ["28/12/2026", "28/02/2027"], ["21/12/2026", "21/12/2026"]]) await assert.rejects(preparar("A", i, f), `${i} ${f}`);
  await assert.rejects(preparar(" \n", "28/12/2026 10:00", "28/12/2026 11:00"), /título/);
});

test("a ferramenta não mostra cartão quando a data é inválida", async () => {
  const vistos: Compromisso[] = [];
  const [f] = ferramentasDeCompromissos((c) => vistos.push(c))(async (acao) => {
    try { return { content: [{ type: "text", text: await acao() }] }; } catch (e) { return { isError: true, content: [{ type: "text", text: (e as Error).message }] }; }
  });
  const r = await f.handler({ titulo: "A", inicio: "01/01/2020 10:00", fim: "01/01/2020 11:00" } as never, {});
  assert.deepEqual([r.isError, vistos.length], [true, 0]);
});

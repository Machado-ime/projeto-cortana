// O dia que acompanha a mensagem e o aviso antes do compromisso, sem IA e sem rede.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Dia, duracao, espacosLivres, lerEventos, tarefasPerto } from "../dia.ts";

const em = (h: number, m = 0, dia = 23, mes = 11, ano = 2026) => new Date(ano, mes, dia, h, m);
const evento = (dia: string, inicio: string | null, fim: string | null, titulo: string, lugar = "", livre = !inicio) => ({ dia: `2026-12-${dia}`, inicio, fim, titulo, lugar, livre });
const SEMANA = JSON.stringify([evento("23", null, null, "Recesso"), evento("23", "14:00", "15:30", "Banca", "Sala 12"), evento("23", "15:00", "16:00", "Dentista"), evento("23", "18:30", "19:00", "Jogo na TV", "", true),
  evento("23", "20:00", "21:00", "Judô"), evento("24", "22:00", "24:00", "Ceia"), evento("25", "00:00", "02:00", "Ceia")]);
const TAREFAS = "ATRASADAS\n  [1] Relatório (prazo: seg 21/12/2026)\n\nHOJE\n  [4] Parafusos (prazo: qua 23/12/2026)\n\nSEM PRAZO\n  [7] Ler o livro";
const ligar = (agenda: () => string, lista = () => TAREFAS) => {
  let vezes = 0;
  const d = new Dia((async (script: string) => { if (script.startsWith("tarefas")) return lista(); vezes++; return agenda(); }) as never);
  return { d, vezes: () => vezes };
};

test("o texto traz horários, espaços livres, quanto falta e as tarefas perto", async () => {
  const { d } = ligar(() => SEMANA);
  await d.conferir(em(18, 10));
  assert.equal(await d.emTexto(em(18, 10)), [
    "Agenda de hoje, lida às 18:10: dia todo Recesso; 14:00-15:30 Banca [Sala 12]; 15:00-16:00 Dentista; 18:30-19:00 Jogo na TV (livre); 20:00-21:00 Judô.",
    "Próximo: Jogo na TV, às 18:30, daqui a 20 min.",
    "Sem compromisso hoje, até as 23h: de agora até 20:00 (1 h 50 min); 21:00-23:00 (2 h).",
    "Agenda de amanhã: 22:00-24:00 Ceia.",
    "Tarefas: 3 abertas.", "- ATRASADA [1] Relatório (prazo: seg 21/12/2026)", "- [4] Parafusos (prazo: qua 23/12/2026)", "- e mais 1, em listar_tarefas"].join("\n"));
  assert.match(await d.emTexto(em(15, 10)), /NÃO FOI LIDA|Acontecendo agora: Banca \[Sala 12\], até 15:30; Dentista, até 16:00\./);
});

test("falha, formato estranho e leitura velha nunca parecem dia livre", async () => {
  for (const ruim of [() => { throw new Error("o Google não respondeu"); }, () => "QUA 23/12 (hoje)", () => JSON.stringify([evento("23", "às três", "x", "Banca")])]) {
    const { d } = ligar(ruim as never);
    await d.conferir(em(10));
    assert.match(await d.emTexto(em(10)), /^Agenda: NÃO FOI LIDA \(.+\)/);
    assert.doesNotMatch(await d.emTexto(em(10)), /nenhum compromisso|Sem compromisso/);
  }
  const { d } = ligar(() => SEMANA, () => { throw new Error("danificado"); });
  assert.match(await d.emTexto(em(10)), /NÃO FOI LIDA[\s\S]*NÃO FORAM LIDAS \(danificado\)/);
  await d.conferir(em(10));
  assert.match(await d.emTexto(em(10, 31)), /NÃO FOI LIDA/);
});

test("relê a cada 10 minutos, 2 minutos depois de uma falha, e na hora em que é perguntada", async () => {
  let cair = false;
  const { d, vezes } = ligar(() => { if (cair) throw new Error("x"); return SEMANA; });
  await Promise.all([d.conferir(em(10)), d.conferir(em(10))]);
  await d.conferir(em(10, 9));
  assert.equal(vezes(), 1);
  cair = true;
  await d.conferir(em(10, 10)); await d.conferir(em(10, 11));
  assert.equal(vezes(), 2);
  assert.match(await d.emTexto(em(10, 11)), /lida às 10:00/); // a leitura boa ainda vale
  await d.conferir(em(10, 12));
  assert.equal(vezes(), 3);
  cair = false;
  await d.conferir(em(10, 13), true);
  assert.equal(vezes(), 4);
  assert.match(await d.emTexto(em(10, 13)), /lida às 10:13/);
});

test("avisa só do que começa nos próximos 15 minutos, sempre com o mesmo id", async () => {
  const { d } = ligar(() => SEMANA);
  await d.conferir(em(19, 40));
  assert.deepEqual([d.chegando(em(19, 44)), d.chegando(em(20))], [[], []]);
  const [a] = d.chegando(em(19, 45)), [b] = d.chegando(em(19, 52));
  assert.deepEqual([a.texto, b.texto, a.id === b.id, a.ate > em(20).getTime()], ["Daqui a 15 min: Judô, às 20:00", "Daqui a 8 min: Judô, às 20:00", true, true]);
});

test("a linha da tela: o que acontece agora, o próximo, e nunca um dia livre sem leitura", async () => {
  const { d } = ligar(() => SEMANA);
  assert.deepEqual(d.resumo(em(10)), { lido: false });
  await d.conferir(em(19, 40));
  assert.deepEqual(d.resumo(em(19, 40)).proximo, { titulo: "Judô", de: em(20).getTime() });
  assert.equal(d.resumo(em(20, 5)).atual?.titulo, "Judô");
});

test("meia-noite, dia cheio e dia inteiro ocupado", () => {
  assert.equal(lerEventos(JSON.stringify([evento("23", "20:00", "24:00", "Festa")]))[0].ate.getDate(), 24);
  for (const cheio of [evento("23", "08:00", "22:45", "Prova"), evento("23", null, null, "Plantão", "", false)]) assert.deepEqual(espacosLivres(lerEventos(JSON.stringify([cheio])), em(9)), []);
  assert.deepEqual([duracao(0), duracao(60 * 60_000), duracao(95 * 60_000)], ["0 min", "1 h", "1 h 35 min"]);
  assert.equal(tarefasPerto("Nenhuma tarefa aberta."), "Tarefas: nenhuma aberta.");
  assert.equal(tarefasPerto("SEM PRAZO\n  [1] A"), "Tarefas: 1 aberta.");
});

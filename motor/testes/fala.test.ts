import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { atenderFala, Fala, frases } from "../fala.ts";

test("fala: tira a formatação e não lê código nem endereço", () => {
  assert.deepEqual(frases("## Agenda de **amanhã**\n\n- Reunião com `equipe` às 09:00 ✅\n* Aula às 15h30, na [sala 2](https://x.com/a_b)"),
    ["Agenda de amanhã. Reunião com equipe às 9 horas.", "Aula às 15 e 30, na sala 2."]);
  assert.deepEqual(frases("Rode assim para ver o resultado:\n```bash\nrm -rf *\n```\nPronto, terminei por aqui."), ["Rode assim para ver o resultado:", "O código está na tela.", "Pronto, terminei por aqui."]);
  assert.deepEqual(frases("Veja mais em https://exemplo.com/a?b=c agora."), ["Veja mais em link na tela agora."]);
  assert.deepEqual(frases("| Tarefa | Prazo |\n|---|---|\n| Entregar relatório | 26/12/2026 |"), ["Tarefa, Prazo. Entregar relatório, 26 de dezembro de 2026."]);
  assert.deepEqual(frases("---\n\n```\nsem fim"), ["O código está na tela."]);
  assert.deepEqual(frases("✅\n\n"), []);
});

test("fala: valores, horas e frases curtas", () => {
  assert.deepEqual(frases("O total foi R$ 1.250,90, e o frete R$ 10,00."), ["O total foi 1250 reais e 90 centavos, e o frete 10 reais."]);
  assert.deepEqual(frases("Oi! Tudo bem? Hoje você tem duas reuniões."), ["Oi! Tudo bem? Hoje você tem duas reuniões."]);
  assert.deepEqual(frases("A versão 2026.12.16 saiu. O e-mail chegou às 8h."), ["A versão 2026.12.16 saiu.", "O e-mail chegou às 8 horas."]);
});

test("fala: texto longo é dividido e tem fim", () => {
  const comprida = frases(`Lista: ${Array.from({ length: 80 }, (_, i) => `item ${i}`).join(", ")}.`);
  assert.ok(comprida.every((f) => f.length <= 220));
  const longa = frases("Esta é uma frase de tamanho comum. ".repeat(200));
  assert.equal(longa.at(-1), "O restante está na tela.");
  assert.ok(longa.join(" ").length < 1_700);
  assert.ok(frases("x".repeat(5_000)).every((f) => f.length <= 220));
});

test("fala: só fala mensagens da conversa, para a própria página", async () => {
  const pedidos: string[] = [];
  const atender = atenderFala({ sintetizar: async (f) => { pedidos.push(f); return Buffer.from("RIFF"); } }, (id) => ({ a: "Primeira frase da resposta. Segunda frase da resposta.", vazia: "✅" })[id]);
  const s = createServer((q, r) => void atender(q, r));
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  const pedir = (q: string, headers = {}) => fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/voz/fala?${q}`, { headers });
  const r = await pedir("id=a&n=1");
  assert.deepEqual([r.status, r.headers.get("x-frases"), await r.text()], [200, "2", "RIFF"]);
  assert.deepEqual(pedidos, ["Segunda frase da resposta."]);
  assert.equal((await pedir("id=a&n=2")).status, 400);
  assert.equal((await pedir("id=b&n=0")).status, 404);
  assert.equal((await pedir("id=vazia&n=0")).status, 204);
  assert.equal((await pedir("id=a&n=0", { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal(pedidos.length, 1);
  s.close();
});

test("fala: voz não instalada vira aviso", async () => {
  await assert.rejects(new Fala("faber", "/nao/existe").sintetizar("Oi"), /instalar\.sh/);
});

test("fala: dias da semana e faixas de horário da agenda", () => {
  assert.deepEqual(frases("QUA 23/12\n14:00-15:30 Reunião de robótica"), ["quarta 23 de dezembro.", "das 14 horas às 15 e 30 Reunião de robótica."]);
  assert.deepEqual(frases("- SEX, 26/12: prova das 8h às 10h"), ["sexta, 26 de dezembro: prova das 8 horas às 10 horas."]);
  assert.deepEqual(frases("- 20:00 às 24:00: Ceia em família"), ["das 20 horas à meia-noite: Ceia em família."]);
  assert.deepEqual(frases("Você vai ter 3 reuniões e o prazo é na sex."), ["Você vai ter 3 reuniões e o prazo é na sexta."]);
  assert.deepEqual(frases("O placar 10-12 e o telefone 21 3333-4444 ficam iguais."), ["O placar 10-12 e o telefone 21 3333-4444 ficam iguais."]);
});

test("fala: a primeira frase longa é partida para ela começar antes", () => {
  const f = frases("Amanhã você tem três compromissos na agenda, começando pela reunião da equipe de robótica logo cedo e terminando com a prova. Quer um resumo?");
  assert.equal(f[0], "Amanhã você tem três compromissos na agenda,");
  assert.match(f[1], /^começando pela reunião/);
});

test("fala: unidades, horas e quantidades por extenso", () => {
  const casos: [string, string][] = [
    ["Hoje faz 36 °C, com mínima de 21ºC.", "Hoje faz 36 graus, com mínima de 21 graus."],
    ["Mín. 22 °C, máx. 31 °C e vento de 15 km/h.", "mínima 22 graus, máxima 31 graus e vento de 15 quilômetros por hora."],
    ["Entre 22-31 °C, com 10 mm de chuva e 30–40% de chance.", "Entre 22 e 31 graus, com 10 milímetros de chuva e 30 a 40% de chance."],
    ["Na serra faz -2 °C de madrugada.", "Na serra faz menos 2 graus de madrugada."],
    ["O estudo leva 2 h 30 min, e o treino, 45 min.", "O estudo leva duas horas e 30 minutos, e o treino, 45 minutos."],
    ["A prova dura 1h30min e a pausa 1 h.", "A prova dura uma hora e 30 minutos e a pausa uma hora."],
    ["O filme tem 1,5 h de duração.", "O filme tem uma hora e meia de duração."],
    ["A aula é às 21h, e o jantar às 22:30.", "A aula é às vinte e uma horas, e o jantar às vinte e duas e 30."],
    ["Acordar às 02:00 e às 01:15 é cedo.", "Acordar às duas horas e às uma e 15 é cedo."],
    ["Coma 500 g de arroz, 1 kg de batata e ande 10 km.", "Coma 500 gramas de arroz, 1 quilo de batata e ande 10 quilômetros."],
    ["O almoço tem 412 kcal, de 2.200 kcal/dia.", "O almoço tem quatrocentas e 12 calorias, de duas mil e duzentas calorias por dia."],
    ["Treine 2x por semana, 3x10 repetições.", "Treine duas vezes por semana, 3 por 10 repetições."],
    ["Você tem 2 tarefas atrasadas e 1 reunião.", "Você tem duas tarefas atrasadas e uma reunião."],
    ["São 2 novas mensagens, 12 aulas e 32 páginas.", "São duas novas mensagens, 12 aulas e trinta e duas páginas."],
    ["Use 1/2 xícara de leite e 1 ½ colher de sal.", "Use meia xícara de leite e uma e meia colher de sal."],
    ["Junte 3/4 de xícara de farinha e 1/2 copo de água.", "Junte três quartos de xícara de farinha e meio copo de água."],
    ["A conta vence em 01/02 e a outra em 21/12.", "A conta vence em primeiro de fevereiro e a outra em 21 de dezembro."],
    ["O computador tem 5,9 GB livres e 1 TB de disco.", "O computador tem 5,9 gigas livres e 1 tera de disco."],
    ["Memória em 6,2/9,9 GB e processador a 71 °C.", "Memória em 6,2 de 9,9 gigas e processador a 71 graus."],
    ["Corra 5 km em 28min30s, no ritmo de 5:30 min/km.", "Corra 5 quilômetros em 28 minutos e 30 segundos, no ritmo de 5 minutos e 30 segundos por quilômetro."],
    ["Faça de 10-12 repetições até às 00:00.", "Faça de 10 a 12 repetições até à meia-noite."],
    ["A fase 1 concluída libera a tarefa 2.", "A fase 1 concluída libera a tarefa 2."],
    ["O placar foi 10-12, na sala 2, no dia 2 de março.", "O placar foi 10-12, na sala 2, no dia 2 de março."],
    ["A versão 2.1.200 saiu com 2 arquivos e 2 projetos.", "A versão 2.1.200 saiu com 2 arquivos e 2 projetos."],
  ];
  for (const [escrito, falado] of casos) assert.equal(frases(escrito).join(" "), falado);
});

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

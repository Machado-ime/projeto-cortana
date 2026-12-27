// O que a tela Saúde recebe, com a origem de exemplo e com outra no lugar dela.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { dormido } from "../../frontend/src/motor/saude.ts";
import { maisDias } from "../../frontend/src/motor/tarefas.ts";
import { OpenProject } from "../openproject.ts";
import { DIAS, EXEMPLO, lerSaude, type FonteDeSaude } from "../saude.ts";
import { criarMotor } from "../servidor.ts";

const AGORA = new Date("2026-12-27T14:30");

test("o exemplo se declara exemplo, não pula dia e não muda ao reabrir", async () => {
  const s = await lerSaude(EXEMPLO, AGORA);
  assert.deepEqual([s.origem.exemplo, s.dias.length, s.dias.at(-1)!.data], [true, DIAS, "2026-12-27"]);
  s.dias.forEach((d, i) => assert.equal(d.data, maisDias("2026-12-27", i + 1 - DIAS)));
  assert.deepEqual(s.dias, (await lerSaude(EXEMPLO, AGORA)).dias);
});

test("os números do exemplo são coerentes, e o que falta não vem como zero", async () => {
  const { dias } = await lerSaude(EXEMPLO, AGORA);
  assert.ok(dias.some((d) => d.valores.repouso === undefined && !d.sono && !d.batimentos.length));
  for (const d of dias) {
    if (d.sono) assert.equal(dormido(d.sono), d.valores.sono);
    assert.equal(d.valores.pressao === undefined, d.minima === undefined);
    for (const b of d.batimentos) assert.ok(b.menor <= b.maior && b.hora < 24);
    for (const v of Object.values(d.valores)) assert.ok(Number.isFinite(v) && v > 0, d.data);
  }
  assert.equal(dias.at(-1)!.batimentos.at(-1)!.hora, 14); // hoje ainda não acabou
});

test("no motor: outra origem entra no lugar do exemplo, a falha aparece e outro site não lê", async () => {
  const pasta = mkdtempSync(`${tmpdir()}/saude-`), site = `${pasta}/dist/`, PORTA = 5187;
  mkdirSync(site); writeFileSync(`${site}index.html`, "<p>HUD");
  let quebrada = false;
  const saude: FonteDeSaude = { nome: "Relógio", exemplo: false, ler: async () => { if (quebrada) throw new Error("sem arquivo"); return [{ data: "2026-12-27", valores: { repouso: 58 }, batimentos: [], treinos: [] }]; } };
  const m = criarMotor({ portas: [PORTA], dados: `${pasta}/dados/`, motor: (() => { throw new Error("não deveria chamar o Claude"); }) as never, site, saude,
    transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }), remoto: undefined });
  await m.ligar();
  after(() => m.desligar());
  const ler = (cab = {}) => fetch(`http://localhost:${PORTA}/motor/saude`, { headers: cab });
  const lida = await (await ler()).json();
  assert.deepEqual([lida.origem.nome, lida.origem.exemplo, lida.dias[0].valores], ["Relógio", false, { repouso: 58 }]);
  assert.equal((await ler({ origin: "https://malvado.com" })).status, 403);
  quebrada = true;
  const r = await ler();
  assert.deepEqual([r.status, await r.json()], [502, { erro: "Não consegui ler os dados de saúde." }]);
});

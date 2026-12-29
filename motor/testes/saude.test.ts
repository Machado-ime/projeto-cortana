// O que a tela Saúde recebe, com a origem de exemplo e com outra no lugar dela.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { dormido } from "../../frontend/src/motor/saude.ts";
import { maisDias } from "../../frontend/src/motor/tarefas.ts";
import { OpenProject } from "../openproject.ts";
import { AVISO_DO_DESLIGADO, AVISO_DO_EXEMPLO, DIAS, EXEMPLO, lerSaude, type FonteDeSaude } from "../saude.ts";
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

test("as regras dela dizem que os números são inventados só enquanto forem de exemplo, e nem fala do painel quando ele está desligado", async () => {
  for (const [saudeNaTela, exemplo] of [[true, true], [true, false], [false, true], [false, false]]) {
    let regras = "";
    const claude = ({ options }: { options: { systemPrompt: { prompt: string } } }) => (async function* () { regras = options.systemPrompt.prompt; yield { type: "result", subtype: "success", is_error: false, session_id: "s", num_turns: 1, duration_ms: 1, total_cost_usd: 0, result: "ok" }; })();
    const m = criarMotor({ portas: [], dados: `${mkdtempSync(`${tmpdir()}/saude-`)}/`, motor: claude as never, saudeNaTela, saude: { ...EXEMPLO, exemplo }, transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }), remoto: undefined });
    await m.receber("pergunta-1", "oi");
    m.desligar();
    assert.deepEqual([regras.includes(AVISO_DO_EXEMPLO), regras.includes(AVISO_DO_DESLIGADO), /abre a saúde/.test(regras), regras.includes("# Perfil do usuário")], [saudeNaTela && exemplo, !saudeNaTela, saudeNaTela, true]);
  }
});

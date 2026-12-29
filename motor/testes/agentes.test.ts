// O mapa da tela Agentes: completo, sem ligação solta, e dizendo a verdade sobre o que está parado.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { fios, funcoesDe } from "../../frontend/src/motor/agentes.ts";
import { areas, modelosDaqui, montarMapa, type Momento } from "../agentes.ts";
import { RAIZ } from "../ferramentas.ts";
import { OpenProject } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";

const TUDO: Momento = {
  modelo: "claude-sonnet-5-5", modeloDaNutricao: "claude-sonnet-5-5", gmail: true, agendaComEscrita: true, nutricao: true, openproject: "ligado",
  saudeNaTela: true, saudeDeExemplo: false, exames: true, relogioLigado: true, relogioPausado: false, aparelhos: 1, voz: { parakeet: true, whisper: true, fala: "dora", falaInstalada: true, chamado: true }, qwen: true,
};
const NADA: Momento = { ...TUDO, gmail: false, agendaComEscrita: false, agendaFalhou: "não lida", nutricao: undefined, openproject: "ausente", saudeDeExemplo: true, exames: false, relogioLigado: false, aparelhos: undefined,
  voz: { parakeet: false, whisper: false, fala: "faber", falaInstalada: false, chamado: false }, qwen: false };
const situacoes = (m: Momento) => Object.fromEntries([...montarMapa(m).cerebros, ...montarMapa(m).executores, ...funcoesDe(montarMapa(m))].map((n) => [n.id, n.situacao]));

test("toda ferramenta da Cortana e da Nutrição está em uma função, e só em uma", () => {
  const doMotor = readdirSync(`${RAIZ}motor`).filter((n) => n.endsWith(".ts")).flatMap((n) => [...readFileSync(`${RAIZ}motor/${n}`, "utf-8").matchAll(/\btool\(\s*"(\w+)"/g)].map((x) => x[1]));
  const daNutricao = [...readFileSync(`${RAIZ}meal-planner/ponte_mcp/servidor.py`, "utf-8").matchAll(/^@.*\n(?:@.*\n)*def (\w+)\(/gm)].map((x) => x[1]);
  assert.ok(doMotor.length > 25 && daNutricao.length > 20, `${doMotor.length} e ${daNutricao.length}`);
  assert.deepEqual(areas(TUDO).flatMap((a) => a.funcoes).flatMap((f) => f.ferramentas ?? []).sort(), [...doMotor, ...daNutricao].sort());
});

test("nenhum nome repetido, nenhuma ligação para o vazio, e todo agente tem cérebro", () => {
  for (const momento of [TUDO, NADA, { ...TUDO, modeloDaNutricao: "claude-haiku-5-5" }]) {
    const m = montarMapa(momento), ids = [...m.cerebros, ...m.executores, ...funcoesDe(m)].map((n) => n.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const f of fios(m)) assert.ok(ids.includes(f.de) && ids.includes(f.para), `${f.de} -> ${f.para}`);
    for (const f of funcoesDe(m)) assert.ok(f.quem.length && (f.cerebros ?? []).every((c) => ids.includes(c)), f.id);
    for (const e of m.executores) assert.equal(e.cerebros.length > 0, e.tipo !== "codigo", e.id);
  }
});

test("o código aparece dividido por setor, cada um com o próprio nome", () => {
  const m = montarMapa(TUDO), codigos = m.executores.filter((e) => e.tipo === "codigo");
  assert.ok(codigos.length >= 8 && codigos.every((e) => !e.nome.startsWith("Código:")), codigos.map((e) => e.nome).join());
  for (const a of m.areas) for (const f of a.funcoes) for (const q of f.quem) if (q.startsWith("codigo")) assert.equal(q, `codigo-${a.id}`);
  const chama = m.executores[0].chama;
  assert.ok(chama.includes("codigo-agenda") && !chama.includes("codigo-saude") && !chama.includes("codigo-sistema")); // a Cortana não lê a saúde
});

test("o que está parado aparece parado", () => {
  assert.deepEqual(Object.entries(situacoes(TUDO)).filter(([, s]) => s !== "ativo"), [["qwen", "parado"]]);
  const s = situacoes({ ...TUDO, nutricao: false });
  assert.deepEqual([s.nutricao, s.fichas, s.cardapio, s.cortana], ["parado", "parado", "parado", "ativo"]);
  const n = situacoes(NADA);
  assert.deepEqual([n.emails, n.mudarAgenda, n.lerAgenda, n.fichas, n.nutricao, n.sinais, n.relogio, n.celular, n.voz, n.falar, n.ligarProjetos, n.qwen], ["parado", "aviso", "aviso", "parado", "parado", "aviso", "parado", "parado", "parado", "parado", "parado", undefined]);
});

test("o cérebro é o modelo configurado, e a Nutrição pode ter outro", () => {
  const cerebro = (m: Momento, id: string) => { const x = montarMapa(m); return x.cerebros.find((c) => c.id === x.executores.find((e) => e.id === id)!.cerebros[0])!.nome; };
  assert.deepEqual(["cortana", "pesquisa", "nutricao"].map((id) => cerebro(TUDO, id)), Array(3).fill("Claude Sonnet 5.5"));
  const outro = { ...TUDO, modeloDaNutricao: "claude-haiku-5-5" };
  assert.deepEqual(["cortana", "pesquisa", "nutricao"].map((id) => cerebro(outro, id)), ["Claude Sonnet 5.5", "Claude Sonnet 5.5", "Claude Haiku 5.5"]);
});

test("os modelos daqui são conferidos pelos arquivos", () => {
  const pasta = mkdtempSync(`${tmpdir()}/agentes-`);
  assert.deepEqual([modelosDaqui(pasta, pasta).voz.parakeet, modelosDaqui(pasta, pasta).qwen], [false, false]);
  mkdirSync(`${pasta}/parakeet`); writeFileSync(`${pasta}/parakeet/encoder.int8.onnx`, "");
  mkdirSync(`${pasta}/Qwen3.5-4B-GGUF`); writeFileSync(`${pasta}/Qwen3.5-4B-GGUF/Qwen3.5-4B-Q4_K_M.gguf`, "");
  assert.deepEqual([modelosDaqui(pasta, pasta).voz.parakeet, modelosDaqui(pasta, pasta).qwen], [true, true]);
});

test("com o painel Saúde desligado, o setor some do mapa", () => {
  const { areas, executores } = montarMapa({ ...TUDO, saudeNaTela: false });
  assert.ok(!areas.some((a) => a.id === "saude") && !executores.some((e) => e.id === "codigo-saude") && areas.some((a) => a.funcoes.some((f) => f.id === "exames")));
});

test("no motor: a tela recebe o mapa, sem chamar o Claude, e outro site não lê", async () => {
  const pasta = mkdtempSync(`${tmpdir()}/agentes-`), PORTA = 5189;
  const m = criarMotor({ saudeNaTela: true, portas: [PORTA], dados: `${pasta}/`, motor: (() => { throw new Error("não deveria chamar o Claude"); }) as never, mealPlanner: "/nao-existe",
    transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }), remoto: undefined });
  await m.ligar();
  after(() => m.desligar());
  const ler = (cab = {}) => fetch(`http://localhost:${PORTA}/motor/agentes`, { headers: cab });
  const d = await (await ler()).json();
  assert.deepEqual([d.executores[0].id, d.executores[0].situacao, d.areas.length], ["cortana", "ativo", 9]);
  assert.equal(d.areas.flatMap((a: { funcoes: { id: string; situacao: string }[] }) => a.funcoes).find((f: { id: string }) => f.id === "fichas").situacao, "parado");
  assert.ok(!JSON.stringify(d).includes('"ferramentas":'));
  assert.equal((await ler({ origin: "https://malvado.com" })).status, 403);
});

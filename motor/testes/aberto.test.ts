// O Claude aberto antes da mensagem, com um Claude de mentira.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { ClaudeAberto } from "../aberto.ts";
import { OpenProject } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";

const pasta = mkdtempSync(`${tmpdir()}/aberto-`);
Object.assign(process.env, { CORTANA_AGENDA: "/nao-existe", CORTANA_GMAIL: "/nao-existe" }); // nunca os dados de verdade
const resposta = (texto: string) => (async function* () {
  yield { type: "system", subtype: "init", session_id: "s1", tools: [], mcp_servers: [], apiKeySource: "none" };
  yield { type: "result", subtype: "success", is_error: false, result: texto, num_turns: 1, duration_ms: 1, total_cost_usd: 0 };
})();
/** Conta o que foi aberto e fechado. `quebra` faz o processo antecipado morrer. */
function deMentira(quebra: "" | "ao abrir" | "ao responder" = "") {
  const v = { abertos: [] as any[], fechados: 0, frios: 0 };
  const abrir = async ({ options }: any) => {
    v.abertos.push(options);
    if (quebra === "ao abrir") throw new Error("não abriu");
    return { close: () => { v.fechados++; }, query: () => (quebra ? (async function* () { throw new Error("morreu"); })() : resposta("antecipada")) };
  };
  const motor = () => { v.frios++; return resposta("comum"); };
  return { v, abrir: abrir as any, motor: motor as any };
}
let n = 0;
function ligar(quebra: Parameters<typeof deMentira>[0] = "", dados = `${pasta}/${n++}/`) {
  const m = deMentira(quebra);
  const c = criarMotor({ portas: [], dados, motor: m.motor, abrir: m.abrir, mealPlanner: "/nao-existe", transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }) });
  return { ...m, c, dados, dizer: async (t: string) => { await c.receber(`msg-${n++}-x`, t); return c.estado().mensagens.at(-1)!.texto; } };
}

test("usa o que já estava aberto, uma vez só, na mesma sessão", async () => {
  const { v, c, dizer } = ligar();
  c.preparar(); c.preparar();
  assert.equal(v.abertos.length, 1);
  assert.equal(await dizer("oi"), "antecipada");
  assert.equal(await dizer("de novo"), "comum"); // sem tela aberta, não prepara sozinho
  c.preparar();
  assert.equal(v.abertos[1].resume, "s1");
  assert.equal(v.frios, 1);
});

test("depois de 4 horas parada ou de 30 pedidos, o que fica aberto não continua a sessão antiga", async () => {
  for (const velha of [{ pedidos: 2, hora: Date.now() - 5 * 3_600_000 }, { pedidos: 30, hora: Date.now() }]) {
    const dados = `${pasta}/${n++}/`, antigas = [{ id: "a", de: "voce", texto: "oi", hora: velha.hora }, { id: "b", de: "cortana", texto: "Só leio a agenda.", hora: velha.hora }];
    mkdirSync(dados); writeFileSync(`${dados}conversa.json`, JSON.stringify({ sessao: "antiga", pedidos: velha.pedidos, mensagens: antigas }));
    const { v, c, dizer } = ligar("", dados);
    c.preparar();
    assert.equal(v.abertos[0].resume, undefined);
    assert.equal(await dizer("e agora?"), "antecipada");
  }
});

test("se o perfil mudou no meio, descarta e abre com o perfil novo", async () => {
  const { v, c, dados, dizer } = ligar();
  c.preparar();
  writeFileSync(`${dados}perfil.md`, "- Gosta de ocre\n");
  assert.equal(await dizer("oi"), "comum");
  assert.deepEqual([v.fechados, v.abertos[0].abortController.signal.aborted], [1, true]);
  c.preparar();
  assert.match(v.abertos[1].systemPrompt.prompt, /1\. Gosta de ocre/);
  assert.equal(v.abertos[1].systemPrompt.snapshot, false);
});

test("se o processo antecipado falhar, a resposta sai do mesmo jeito", async () => {
  for (const quebra of ["ao abrir", "ao responder"] as const) {
    const { c, dizer } = ligar(quebra);
    c.preparar();
    assert.equal(await dizer("oi"), "comum", quebra);
  }
});

test("fecha sozinho depois do prazo e não abre com pouca memória", async () => {
  const { v, abrir } = deMentira();
  const curto = new ClaudeAberto(abrir, 20);
  curto.preparar("a", (abortController) => ({ abortController }));
  await new Promise((ok) => setTimeout(ok, 60));
  assert.deepEqual([curto.pegar("a"), v.fechados], [undefined, 1]);
  new ClaudeAberto(abrir, 20, () => 1024).preparar("a", () => ({}));
  assert.equal(v.abertos.length, 1);
});

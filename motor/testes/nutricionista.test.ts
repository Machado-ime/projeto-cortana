// O agente de Nutrição, com um Claude e uma Nutrição de mentira.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { after, beforeEach, test } from "node:test";
import { Aprovacoes } from "../aprovacoes.ts";
import { criarGuardaDoMealPlanner } from "../ferramentas.ts";
import { OpenProject } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";

const pasta = mkdtempSync(`${tmpdir()}/nutricionista-`), P = 5195;
mkdirSync(`${pasta}/dist/`); writeFileSync(`${pasta}/dist/index.html`, "<p>HUD"); writeFileSync(`${pasta}/navegador.token`, "da-tela"); writeFileSync(`${pasta}/cortana.token`, "da-cortana");
type Chegou = { rota: string; corpo: any; chave?: string };
let chegaram: Chegou[] = [], pedidos: any[] = [], regras = false, formato = true, claude: () => object | Promise<object>;
const certo = () => ({ subtype: "success", is_error: false, result: "", structured_output: { dia: null, refeicoes: [] } });
beforeEach(() => { chegaram = []; pedidos = []; regras = false; formato = true; claude = certo; });

const falsa = createServer(async (req, res) => {
  let texto = "";
  for await (const p of req) texto += p;
  const corpo = JSON.parse(texto), fim = (codigo: number, d: object) => void res.writeHead(codigo, { "content-type": "application/json" }).end(JSON.stringify(d));
  chegaram.push({ rota: req.url!, corpo, chave: req.headers.authorization ?? req.headers.cookie });
  if (req.url === "/api/agente/pedido") return corpo.data === "2099-01-01" ? fim(422, { erro: "Esse dia ainda não chegou." }) : fim(200, regras ? { regras: true } : { id: 7, sistema: "INSTRUÇÕES", pergunta: `Frase:\n${corpo.texto}`, esquema: { type: "object" } });
  if (req.url === "/api/agente/7/resposta") return formato ? fim(200, {}) : fim(502, { erro: "fora do formato" });
  fim(200, { data: "2026-12-22", fichas: [{ id: 1 }], notas: [] });
});
await new Promise<void>((ok) => falsa.listen(0, "127.0.0.1", ok));
Object.assign(process.env, { CORTANA_AGENDA: "/nao-existe", CORTANA_GMAIL: "/nao-existe", MEAL_PLANNER_SEGREDOS: pasta, MEAL_PLANNER_PORTA: String((falsa.address() as AddressInfo).port) });

const motor = ((p: any) => (async function* () { pedidos.push(p); yield { type: "result", num_turns: 1, duration_ms: 1, ...(await claude()) }; })()) as never;
const m = criarMotor({ portas: [P], dados: `${pasta}/dados/`, motor, site: `${pasta}/dist/`, transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }) });
await m.ligar();
after(() => { m.desligar(); falsa.close(); });
async function escrever(corpo: object, cab: Record<string, string> = {}) {
  const r = await fetch(`http://localhost:${P}/nutricao/agente`, { method: "POST", headers: { origin: `http://localhost:${P}`, "content-type": "application/json", ...cab }, body: JSON.stringify(corpo) });
  return { codigo: r.status, corpo: await r.json() as any };
}

test("a frase da tela passa pelo agente, isolado, e vira ficha", async () => {
  const r = await escrever({ texto: "comi 2 ovos", refeicao: "almoço" });
  assert.deepEqual([r.codigo, r.corpo.fichas, r.corpo.aviso], [200, [{ id: 1 }], undefined]);
  assert.deepEqual(chegaram.map((c) => c.rota), ["/api/agente/pedido", "/api/agente/7/resposta", "/api/fichas"]);
  assert.ok(chegaram.every((c) => c.chave === "meal_planner=da-tela"));
  const { prompt, options: o } = pedidos[0];
  assert.deepEqual([prompt, o.systemPrompt, o.tools, o.mcpServers, o.persistSession, o.settingSources, o.outputFormat], ["Frase:\ncomi 2 ovos", "INSTRUÇÕES", [], undefined, false, [], { type: "json_schema", schema: { type: "object" } }]);
  assert.match(o.model, /sonnet/);
  assert.deepEqual([JSON.parse(chegaram[1].corpo.resposta), chegaram[1].corpo.modelo, chegaram[1].corpo.erro, chegaram[2].corpo], [{ dia: null, refeicoes: [] }, o.model, "", { interpretacao: 7 }]);
});

test("se o agente falhar, as regras leem, e a tela diz isso", async () => {
  for (const falha of [() => { throw new Error("connect ENOTFOUND"); }, () => ({ subtype: "error_max_turns" }), () => ({ subtype: "success", is_error: true, result: "API Error: x" })]) {
    chegaram = []; claude = falha;
    const r = await escrever({ texto: "2 ovos" });
    assert.deepEqual([r.codigo, chegaram.at(-1)!.corpo], [200, { texto: "2 ovos", data: null, refeicao: null }]);
    assert.match(r.corpo.aviso, /^O agente não leu esta: .+confira com mais atenção/);
    assert.ok(chegaram[1].corpo.erro && !chegaram[1].corpo.resposta); // a falha também fica guardada
  }
  claude = certo; formato = false;
  assert.match((await escrever({ texto: "2 ovos" })).corpo.aviso, /fora do formato/);
  formato = true; regras = true; chegaram = []; pedidos = [];
  assert.equal((await escrever({ texto: "o mesmo de ontem" })).corpo.aviso, undefined);
  assert.deepEqual([pedidos.length, chegaram.map((c) => c.rota)], [0, ["/api/agente/pedido", "/api/fichas"]]);
});

test("recusa o que não serve, sem chamar o Claude", async () => {
  assert.deepEqual([(await escrever({ texto: " " })).codigo, (await escrever({ texto: "x".repeat(2001) })).codigo, (await escrever({ texto: "x" }, { origin: "https://malvado.com" })).codigo], [400, 400, 403]);
  assert.deepEqual(await escrever({ texto: "2 ovos", data: "2099-01-01" }), { codigo: 422, corpo: { erro: "Esse dia ainda não chegou." } });
  assert.equal(pedidos.length, 0);
});

test("na conversa, log_food leva a leitura do agente, e o número nunca é o que o modelo escreveu", async () => {
  const guarda = (ler?: any) => criarGuardaDoMealPlanner(new Aprovacoes(() => {}), () => false, ler).PreToolUse[1].hooks[0];
  const usar = async (ler?: any) => ((await guarda(ler)({ tool_name: "mcp__meal-planner__log_food", tool_input: { texto: "2 ovos", interpretacao: 99 } } as never, "t", { signal: new AbortController().signal })) as any).hookSpecificOutput.updatedInput;
  assert.deepEqual(await usar(async () => ({ interpretacao: 7 })), { texto: "2 ovos", interpretacao: 7 });
  assert.deepEqual(await usar(async () => ({ aviso: "falhou" })), { texto: "2 ovos" });
  assert.deepEqual(await usar(async () => { throw new Error("desligada"); }), { texto: "2 ovos" });
});

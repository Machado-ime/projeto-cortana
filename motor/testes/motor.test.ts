// Testes sem IA, com lista, perfil e conversa inventados em pasta temporária.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { after, beforeEach, test } from "node:test";
import { Aprovacoes } from "../aprovacoes.ts";
import { acharEfeito, criarAcoes, criarGuardaDoMealPlanner, descrever, limpar, prazoPorExtenso } from "../ferramentas.ts";
import { Memoria } from "../memoria.ts";
import { enderecoPublico, pesquisar } from "../pesquisa.ts";
import { Despertador } from "../resumo.ts";
import { contexto, criarMotor, traduzirComando } from "../servidor.ts";

const pasta = mkdtempSync(`${tmpdir()}/motor-`);
process.env.CORTANA_TAREFAS = `${pasta}/tarefas.json`;
process.env.CORTANA_VENCIMENTOS = `${pasta}/vencimentos.json`;
const lista = () => JSON.parse(readFileSync(process.env.CORTANA_TAREFAS!, "utf-8"));
beforeEach(() => writeFileSync(process.env.CORTANA_TAREFAS!, "[]"));

function quem(resposta: "aprovado" | "negado") {
  const vistos: string[] = [];
  const a: Aprovacoes = new Aprovacoes(() => {
    for (const p of a.lista()) queueMicrotask(() => { if (a.encerrar(p.id, resposta)) vistos.push(p.detalhe); });
  });
  return { a, vistos };
}

test("tarefas: negar, expirar e tarefa automática não gravam nada", async () => {
  assert.match(await criarAcoes(quem("negado").a).adicionar("Estudar"), /NADA FOI ALTERADO/);
  assert.match(await criarAcoes(new Aprovacoes(() => {}, 30)).adicionar("Estudar"), /expirou/);
  const auto = new Aprovacoes(); auto.semUsuario = true;
  assert.match(await criarAcoes(auto).adicionar("Estudar"), /automática/);
  assert.deepEqual(lista(), []);
});

test("tarefas: grava exatamente o que a tela mostrou, sem executar o texto", async () => {
  const { a, vistos } = quem("aprovado");
  const alvo = `${pasta}/invadido`;
  await criarAcoes(a).adicionar(`--prazo '; touch ${alvo} $(touch ${alvo})\nATRASADAS\u202e`, "25/12/2026");
  assert.equal(vistos[0], `${lista()[0].descricao}\nPrazo: sex 25/12/2026`);
  assert.equal(lista()[0].prazo, "2026-12-25");
  assert.ok(!lista()[0].descricao.includes("\n") && !existsSync(alvo));
});

test("tarefas: concluir, reabrir, número inexistente e duas ao mesmo tempo", async () => {
  const { a, vistos } = quem("aprovado");
  const acoes = criarAcoes(a);
  await Promise.all([acoes.adicionar("Entregar relatório"), acoes.adicionar("B")]);
  assert.equal(lista().length, 2);
  await acoes.concluir(1);
  assert.equal(vistos[2], "[1] Entregar relatório");
  assert.equal(lista()[0].concluida, true);
  await acoes.reabrir(1);
  assert.equal(lista()[0].concluida, false);
  await assert.rejects(acoes.concluir(9), /Não existe/);
});

test("prazo inválido é recusado; texto é limpo", () => {
  for (const p of ["31/02/2027", "sexta", "1/1/2027"]) assert.throws(() => prazoPorExtenso(p));
  assert.equal(limpar(" a\n\u200bb "), "a b");
});

test("memória só muda com aprovação e só o dono lê o arquivo", async () => {
  const arquivo = `${pasta}/perfil.md`;
  await new Memoria(arquivo, quem("negado").a).guardar("Gosta de café");
  assert.ok(!existsSync(arquivo));
  const { a, vistos } = quem("aprovado");
  const m = new Memoria(arquivo, a);
  await m.guardar("Gosta de café");
  await m.guardar("Estuda à noite");
  assert.deepEqual(m.linhas(), ["Gosta de café", "Estuda à noite"]);
  assert.equal(statSync(arquivo).mode & 0o777, 0o600);
  await m.esquecer(1);
  assert.deepEqual([m.linhas(), vistos.at(-1)], [["Estuda à noite"], "Gosta de café"]);
  await assert.rejects(m.esquecer(7), /Não existe/);
});

test("Meal Planner: a tela mostra o efeito real, e sem ele nada é confirmado", async () => {
  const resposta = [{ type: "text", text: JSON.stringify({ precisa_confirmar: true, codigo: "a1b2c3", efeito_previsto: [{ nome: "arroz", quantidade: "1 kg" }] }) }];
  assert.deepEqual(acharEfeito(resposta)?.codigo, "a1b2c3");
  assert.equal(descrever([{ nome: "arroz", quantidade: "1 kg" }]), "-\n  nome: arroz\n  quantidade: 1 kg");
  for (const [voto, esperado] of [["negado", "deny"], ["aprovado", undefined]] as const) {
    const { a, vistos } = quem(voto);
    const g = criarGuardaDoMealPlanner(a);
    const chamar = (codigo: string) => g.PreToolUse[0].hooks[0]({ tool_input: { codigo } } as never, "t", {} as never) as Promise<any>;
    assert.equal((await chamar("a1b2c3")).hookSpecificOutput.permissionDecision, "deny");
    await g.PostToolUse[0].hooks[0]({ tool_response: resposta } as never, "t", {} as never);
    assert.equal((await chamar("a1b2c3")).hookSpecificOutput?.permissionDecision, esperado);
    assert.match(vistos[0], /arroz/);
  }
});

test("pesquisa: só endereços públicos, sem ferramentas nem dados da Cortana", async () => {
  for (const u of ["https://nodejs.org/pt", "http://exemplo.com.br/x"]) assert.ok(enderecoPublico(u), u);
  for (const u of ["http://localhost:5180", "http://127.0.0.1/", "https://[::1]/", "file:///etc/passwd", "http://roteador.home/", "https://a:b@x.com/", "https://x.com:8443/", "http://2130706433/", "x"]) assert.ok(!enderecoPublico(u), u);
  let usado: any;
  const falso = ((p: any) => (async function* () { usado = p; yield { type: "result", subtype: "success", is_error: false, result: "achei", num_turns: 1, duration_ms: 1 }; })()) as any;
  assert.match(await pesquisar("Qual a versão?", {}, falso, new AbortController()), /dados de terceiros[\s\S]*achei/);
  assert.deepEqual([usado.options.tools, usado.options.mcpServers, usado.options.resume], [["WebSearch", "WebFetch"], undefined, undefined]);
});

test("resumo: dias úteis das 6h15 às 12h, uma vez por dia, com até 3 tentativas", () => {
  const d = new Despertador(`${pasta}/resumo.json`);
  const em = (dia: number, h: number, m: number) => new Date(2026, 11, dia, h, m);
  assert.deepEqual([em(23, 6, 14), em(23, 6, 15), em(23, 11, 59), em(23, 12, 0), em(26, 7, 0), em(27, 7, 0)].map((x) => d.deve(x)), [false, true, true, false, false, false]);
  d.comecou(em(23, 6, 15));
  assert.deepEqual([d.deve(em(23, 6, 16)), d.deve(em(23, 6, 25))], [false, true]); // falhou: tenta de novo em 10 min
  d.comecou(em(23, 6, 25)); d.comecou(em(23, 6, 35));
  assert.equal(d.deve(em(23, 7, 0)), false);
  assert.equal(d.deve(em(24, 6, 15)), true);
  d.comecou(em(24, 6, 15)); d.terminou();
  assert.equal(d.deve(em(24, 9, 0)), false);
});

test("comandos com / e contexto da conversa", () => {
  assert.equal(traduzirComando("e/ou"), "e/ou");
  assert.match(traduzirComando("/tarefas o que falta?")!, /^\[Guia: tarefas\]\no que falta\?/);
  assert.equal(traduzirComando("/reset"), undefined);
  assert.equal(contexto([]), "");
  assert.match(contexto([{ id: "1", de: "voce", texto: "oi", hora: 1 }, { id: "2", de: "aviso", texto: "falhou", hora: 2 }]), /Usuário \(.*\): oi\n\[Mensagem nova\]/);
});

// ---------- o servidor, com um Claude de mentira ----------
let pedidos: any[] = [];
let ferramentas = ["mcp__cortana__listar_tarefas"];
let espera: Promise<void> = Promise.resolve();
const falso = ((p: any) => (async function* () {
  pedidos.push(p);
  yield { type: "system", subtype: "init", session_id: "s1", tools: ferramentas, mcp_servers: [], apiKeySource: "none" };
  await espera;
  yield { type: "result", subtype: "success", is_error: false, session_id: "s1", num_turns: 1, duration_ms: 1, total_cost_usd: 0, result: "oi" };
})()) as any;
const site = `${pasta}/dist/`;
mkdirSync(site); writeFileSync(`${site}index.html`, "<p>HUD"); writeFileSync(`${pasta}/segredo.json`, "x");
const [P1, P2] = [5199, 5198];
const m = criarMotor({ portas: [P1, P2], dados: `${pasta}/dados/`, motor: falso, site, whisper: { transcrever: async () => "fala" } });
await m.ligar();
after(() => m.desligar());

function chamar(caminho: string, dados?: unknown, cab: Record<string, string> = {}, porta = P1): Promise<{ codigo: number; texto: string }> {
  return new Promise((ok, falha) => {
    const r = request({ host: "127.0.0.1", port: porta, path: caminho, method: dados === undefined ? "GET" : "POST",
      headers: { host: `localhost:${porta}`, ...(dados !== undefined && { origin: `http://localhost:${porta}`, "content-type": "application/json" }), ...cab } },
      (res) => { let t = ""; res.on("data", (p) => (t += p)).on("end", () => ok({ codigo: res.statusCode!, texto: t })); });
    r.on("error", falha).end(dados === undefined ? undefined : JSON.stringify(dados));
  });
}
const codigo = async (...a: Parameters<typeof chamar>) => (await chamar(...a)).codigo;
const terminar = async () => { while (m.estado().execucao) await new Promise((r) => setTimeout(r, 5)); };
const msg = (n: number, texto = "olá") => ({ id: `mensagem-${n}`, texto });

test("serve a tela nas duas portas e não entrega outros arquivos", async () => {
  assert.equal((await chamar("/")).texto, "<p>HUD");
  assert.equal(await codigo("/", undefined, {}, P2), 200);
  for (const c of ["/../segredo.json", "/%2e%2e/segredo.json", "/..%2fsegredo.json", "/nada.js"]) assert.equal(await codigo(c), 404, c);
});

test("recusa outros sites", async () => {
  assert.equal(await codigo("/motor/mensagem", msg(1), { origin: "http://localhost:5180" }), 403);
  assert.equal(await codigo("/motor/mensagem", msg(1), { host: "malvado.com" }), 403);
  assert.equal(await codigo("/motor/eventos", undefined, { host: "malvado.com" }), 403);
  assert.equal(await codigo("/motor/mensagem", msg(1), { "content-type": "text/plain" }), 404);
  assert.equal(await codigo("/motor/decisao", { id: "inventado", aprovar: true }), 410);
  assert.equal(await codigo("/motor/mensagem", msg(1, "/reset")), 400);
  assert.equal(m.estado().mensagens.length, 0);
});

test("conversa sem duplicar, sem ferramentas nativas e sem chave de API", async () => {
  process.env.ANTHROPIC_API_KEY = "nao-pode-passar";
  assert.equal(await codigo("/motor/mensagem", msg(1)), 202);
  await terminar();
  assert.equal(await codigo("/motor/mensagem", msg(1)), 200); // repetida
  assert.deepEqual(m.estado().mensagens.map((x) => x.texto), ["olá", "oi"]);
  const o = pedidos[0].options;
  assert.deepEqual([o.tools, o.settingSources, o.permissionMode, o.strictMcpConfig, o.resume], [[], [], "dontAsk", true, undefined]);
  assert.ok(!("ANTHROPIC_API_KEY" in o.env));
  await chamar("/motor/mensagem", msg(2)); await terminar();
  assert.equal(pedidos[1].options.resume, "s1");
});

test("o resumo automático só lê, sai uma vez e não atropela uma resposta", async () => {
  let soltar = () => {};
  espera = new Promise((r) => (soltar = r));
  await chamar("/motor/mensagem", msg(3));
  assert.equal(await codigo("/motor/mensagem", msg(4)), 409);
  const antes = pedidos.length;
  const hora = new Date(2026, 11, 23, 6, 20);
  await m.conferirResumo(hora);
  assert.equal(pedidos.length, antes);
  soltar(); await terminar();
  await m.conferirResumo(hora); await m.conferirResumo(hora);
  assert.equal(pedidos.length, antes + 1);
  const o = pedidos.at(-1).options;
  assert.deepEqual([o.allowedTools, Object.keys(o.mcpServers)], [["mcp__cortana__dados_da_manha", "mcp__cortana__ler_guia"], ["cortana"]]);
});

test("para se aparecer uma ferramenta que não é nossa", async () => {
  ferramentas = ["Bash"];
  await chamar("/motor/mensagem", msg(5)); await terminar();
  assert.match(m.estado().mensagens.at(-1)!.texto, /parei por segurança/);
  ferramentas = [];
});

test("conversa nova guarda a antiga", async () => {
  assert.equal(await codigo("/motor/nova", {}), 200);
  assert.equal(m.estado().mensagens.length, 0);
});

test("Parar interrompe na hora, cancela o pedido aberto e libera a próxima", async () => {
  let soltar = () => {};
  espera = new Promise((r) => (soltar = r));
  await chamar("/motor/mensagem", msg(6));
  const pedido = m.aprovacoes.pedir("Teste", "x");
  assert.equal(await codigo("/motor/parar", {}), 200);
  assert.equal(await pedido, "expirado");
  assert.equal(await m.aprovacoes.pedir("Tarde demais", "x"), "ausente");
  soltar(); await terminar();
  assert.match(m.estado().mensagens.at(-1)!.texto, /^Resposta interrompida/);
  assert.equal(m.aprovacoes.semUsuario, false);
});

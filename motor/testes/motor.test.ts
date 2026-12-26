// Testes sem IA, com lista, perfil e conversa inventados em pasta temporária.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { after, beforeEach, test } from "node:test";
import { Aprovacoes } from "../aprovacoes.ts";
import { acharEfeito, criarGuardaDoMealPlanner, descrever, limpar, prazoPorExtenso } from "../ferramentas.ts";
import { Memoria } from "../memoria.ts";
import { OpenProject } from "../openproject.ts";
import { enderecoPublico, pesquisar } from "../pesquisa.ts";
import { arrumarSemana, Despertador, SEMANA } from "../resumo.ts";
import { contexto, criarMotor, oQueFalta, traduzirComando } from "../servidor.ts";
import { Sistema } from "../sistema.ts";

const pasta = mkdtempSync(`${tmpdir()}/motor-`);
process.env.CORTANA_TAREFAS = `${pasta}/tarefas.json`;
process.env.CORTANA_VENCIMENTOS = `${pasta}/vencimentos.json`;
Object.assign(process.env, { CORTANA_AGENDA: "/nao-existe", CORTANA_GMAIL: "/nao-existe", CORTANA_AGENDA_GOOGLE: "/nao-existe" }); // nunca os dados de verdade
const lista = () => { const d = JSON.parse(readFileSync(process.env.CORTANA_TAREFAS!, "utf-8")); return d.tarefas ?? d; };
beforeEach(() => writeFileSync(process.env.CORTANA_TAREFAS!, "[]"));

function quem(resposta: "aprovado" | "negado") {
  const vistos: string[] = [];
  const a: Aprovacoes = new Aprovacoes(() => {
    for (const p of a.lista()) queueMicrotask(() => { if (a.encerrar(p.id, resposta)) vistos.push(p.detalhe); });
  });
  return { a, vistos };
}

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

test("resumo da semana: domingo às 19h até segunda às 12h, uma vez, inclusive na virada do ano", () => {
  const d = new Despertador(`${pasta}/semana.json`, SEMANA);
  const em = (dia: number, h: number, m = 0, mes = 11, ano = 2026) => new Date(ano, mes, dia, h, m);
  assert.deepEqual([em(26, 19), em(27, 18, 59), em(27, 19), em(27, 23, 59), em(28, 0), em(28, 11, 59), em(28, 12), em(29, 9)].map((x) => d.deve(x)),
    [false, false, true, true, true, true, false, false]);
  assert.equal(d.comecou(em(27, 19)), "2026-12-27");
  assert.deepEqual([d.ultimaChance(em(27, 19)), d.ultimaChance(em(28, 11, 55))], [false, true]);
  d.terminou();
  assert.deepEqual([d.deve(em(27, 20)), d.deve(em(28, 9))], [false, false]); // já saiu: não repete na segunda
  assert.equal(d.deve(em(3, 19, 0, 0, 2027)), true); // domingo seguinte
  assert.equal(SEMANA(em(1, 8, 0, 1, 2027)), "2027-1-31"); // segunda, dia 1º: vale o domingo do outro mês
});

test("resumo da semana: títulos e listas para a tela, sem mudar os dados", () => {
  assert.equal(arrumarSemana("RESUMO DA SEMANA: domingo, 27/12/2026\n\n== TAREFAS ABERTAS ==\nATRASADAS\n  [1] Velha (prazo: sex 25/12/2020)\n\n== AGENDA: HOJE E PRÓXIMOS 7 DIAS ==\nFALHOU, não foi lida: sem internet"),
    "## Resumo da semana: domingo, 27/12/2026\n\n### Tarefas abertas\n**Atrasadas**\n- Velha (sex 25/12/2020)\n\n### Agenda: hoje e próximos 7 dias\nFALHOU, não foi lida: sem internet");
});

test("comandos com / e contexto da conversa", () => {
  assert.equal(traduzirComando("e/ou"), "e/ou");
  assert.match(traduzirComando("/tarefas o que falta?")!, /^\[Guia: tarefas\]\no que falta\?/);
  assert.equal(traduzirComando("/reset"), undefined);
  assert.equal(contexto([]), "");
  assert.match(contexto([{ id: "1", de: "voce", texto: "oi", hora: 1 }, { id: "2", de: "aviso", texto: "falhou", hora: 2 }]), /Usuário \(.*\): oi\n\[Mensagem nova\]/);
});

test("a tela só recebe as mensagens que ela ainda não tem", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => ({ id, de: "voce" as const, texto: id, hora: 1 }));
  assert.deepEqual(oQueFalta([], [a, b]), { manter: [0, 0], mensagens: [a, b] });
  assert.deepEqual(oQueFalta([a, b], [a, b]), { manter: [0, 2], mensagens: [] });
  assert.deepEqual(oQueFalta([a, b], [a, b, c]), { manter: [0, 2], mensagens: [c] });
  assert.deepEqual(oQueFalta([a, b, c], [b, c, d]), { manter: [1, 3], mensagens: [d] }); // a mais antiga saiu
  assert.deepEqual(oQueFalta([a, b], [c]), { manter: [0, 0], mensagens: [c] }); // outra conversa
  assert.deepEqual(oQueFalta([a, b], []), { manter: [0, 0], mensagens: [] });
});

// ---------- o servidor, com um Claude de mentira ----------
let pedidos: any[] = [];
let ferramentas = ["mcp__cortana__listar_tarefas"];
let espera: Promise<void> = Promise.resolve();
let quebra: any[] = []; // o que o Claude manda no lugar da resposta, uma vez
const resultado = { type: "result", subtype: "success", is_error: false, session_id: "s1", num_turns: 1, duration_ms: 1, total_cost_usd: 0, result: "oi" };
const falso = ((p: any) => (async function* () {
  pedidos.push(p);
  yield { type: "system", subtype: "init", session_id: "s1", tools: ferramentas, mcp_servers: [], apiKeySource: "none" };
  await espera;
  yield { type: "rate_limit_event", rate_limit_info: { unifiedWindows: { seven_day: { utilization: 0.42, resetsAt: 4102444800 } } } };
  yield* quebra.length ? quebra.splice(0) : [resultado];
})()) as any;
const site = `${pasta}/dist/`;
mkdirSync(site); writeFileSync(`${site}index.html`, "<p>HUD"); writeFileSync(`${pasta}/segredo.json`, "x");
const [P1, P2] = [5199, 5198];
let ligado = "active";
const openproject = new OpenProject({ endereco: "http://127.0.0.1:9", arquivo: `${pasta}/chave`, controlar: async (acao) => {
  if (acao !== "is-active") ligado = acao === "start" ? "active" : "inactive";
  return { certo: true, texto: ligado };
} });
writeFileSync(`${pasta}/chave`, "x");
const sistema = new Sistema({ comando: ["sh", "-c", "echo '{\"cpu\":7}'; sleep 9"], descanso: 1 });
const m = criarMotor({ portas: [P1, P2], dados: `${pasta}/dados/`, motor: falso, site, transcricao: { transcrever: async () => "fala" }, openproject, sistema });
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

test("um pedido com várias mudanças: só as marcadas são feitas, e aprovar sem nenhuma não vale", async () => {
  const feitas: string[] = [];
  const pedido = m.aprovacoes.fazer("Teste", ["A", "B", "C"].map((texto) => ({ texto, fazer: async () => { feitas.push(texto); return texto; } })));
  const { id, itens } = m.estado().pedidos[0];
  assert.deepEqual(itens, ["A", "B", "C"]);
  assert.deepEqual([await codigo("/motor/decisao", { id, aprovar: true, marcados: [] }), await codigo("/motor/decisao", { id, aprovar: true, marcados: [2, 0] })], [400, 200]);
  assert.match((await pedido).texto, /^A\nC\nELE DESMARCOU, e não foi feito: B\./);
  assert.deepEqual(feitas, ["A", "C"]);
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
  m.avisos.avisar({ id: "tarefa-4", tipo: "tarefa", numero: 4, texto: "Lembrete: Ligar" });
  await chamar("/motor/mensagem", msg(2)); await terminar();
  assert.match(pedidos[1].prompt, /\n- Lembrete: Ligar \(tarefa 4\)\n/); // o número só o Claude vê
  assert.equal(pedidos[1].options.resume, "s1");
  assert.deepEqual([m.estado().plano?.semana?.uso, m.estado().dia.lido], [42, false]);
});

test("cada tela recebe o que falta para ela, e a que não pede assim recebe sempre tudo", async () => {
  const abrirTela = async (caminho: string) => {
    const vistos: any[] = [];
    let resto = "";
    const r = request({ host: "127.0.0.1", port: P1, path: caminho, headers: { host: `localhost:${P1}` } }, (res) => res.on("data", (p) => {
      const partes = (resto += p).split("\n\n"); resto = partes.pop()!;
      for (const x of partes) if (x.includes("event: estado")) vistos.push(JSON.parse(x.slice(x.indexOf("data: ") + 6)));
    }).on("error", () => {}));
    r.on("error", () => {}).end();
    while (!vistos.length) await new Promise((ok) => setTimeout(ok, 5));
    return { vistos, textos: (i: number) => vistos.at(i).mensagens.map((x: any) => x.texto), fechar: () => r.destroy() };
  };
  const [nova, velha] = [await abrirTela("/motor/eventos?novas"), await abrirTela("/motor/eventos")];
  const antes = m.estado().mensagens.length;
  assert.deepEqual([nova.vistos[0].manter, nova.vistos[0].mensagens.length, velha.vistos[0].manter, velha.vistos[0].mensagens.length], [[0, 0], antes, undefined, antes]);
  await chamar("/motor/mensagem", msg(60, "mais uma")); await terminar();
  while (velha.textos(-1).length < antes + 2 || nova.vistos.at(-1).execucao) await new Promise((ok) => setTimeout(ok, 5));
  // Juntando o que chegou, a tela nova fica com a mesma conversa da velha.
  const junta = nova.vistos.reduce((tem: any[], e) => [...tem.slice(...(e.manter as [number, number])), ...e.mensagens], []);
  assert.deepEqual(junta, velha.vistos.at(-1).mensagens);
  assert.equal(nova.vistos.slice(1).flatMap((e) => e.mensagens).length, 2); // a pergunta e a resposta, uma vez cada
  nova.fechar(); velha.fechar();
});

test("o resumo automático só lê, sai uma vez e não atropela uma resposta", async () => {
  let soltar = () => {};
  espera = new Promise((r) => (soltar = r));
  const antes = pedidos.length + 1;
  await chamar("/motor/mensagem", msg(3));
  assert.equal(await codigo("/motor/mensagem", msg(4)), 409);
  while (pedidos.length < antes) await new Promise((r) => setTimeout(r, 20)); // o dia é lido antes de chamar o Claude
  const hora = new Date(2026, 11, 23, 6, 20);
  await m.conferirResumo(hora);
  assert.equal(pedidos.length, antes);
  soltar(); await terminar();
  await m.conferirResumo(hora); await m.conferirResumo(hora);
  assert.equal(pedidos.length, antes + 1);
  const o = pedidos.at(-1).options;
  assert.deepEqual([o.allowedTools, Object.keys(o.mcpServers)], [["dados_da_manha", "ler_guia", "dados_do_dia", "montar_dia"].map((f) => `mcp__cortana__${f}`), ["cortana"]]);
});

test("o resumo da semana sai sem o Claude, uma vez, espera a resposta e mostra a falha", async () => {
  const scripts = `${pasta}/scripts/`;
  mkdirSync(`${scripts}resumo`, { recursive: true });
  const script = (corpo: string) => writeFileSync(`${scripts}resumo/resumo.py`, corpo);
  const sai = (texto: string) => script(`import sys\nassert sys.argv[1:] == ["semana"]\nprint(${JSON.stringify(texto)})`);
  process.env.CORTANA_SCRIPTS = scripts;
  const da = (parte: string) => m.estado().mensagens.filter((x) => x.id.includes(parte));
  const em = (dia: number, h: number, min = 0, mes = 11, ano = 2026) => new Date(ano, mes, dia, h, min);
  try {
    // Uma parte falha: tenta de novo, e só mostra a falha na última vez.
    sai("RESUMO DA SEMANA: domingo\n\n== AGENDA ==\nFALHOU, não foi lida: sem internet");
    await m.conferirSemana(em(27, 19));
    await m.conferirSemana(em(27, 19, 5));
    assert.equal(da("semana-").length, 0);
    sai("RESUMO DA SEMANA: domingo\n\n== AGENDA ==\nNenhum compromisso.");
    // Uma resposta em andamento: o resumo não começa.
    let soltar = () => {};
    espera = new Promise((r) => (soltar = r));
    await chamar("/motor/mensagem", msg(20));
    await m.conferirSemana(em(27, 19, 10));
    assert.equal(da("semana-").length, 0);
    soltar(); await terminar();
    const antes = pedidos.length;
    // Uma pergunta feita durante a leitura: o resumo entra depois da resposta.
    espera = new Promise((r) => (soltar = r));
    const lendo = m.conferirSemana(em(27, 19, 11));
    await chamar("/motor/mensagem", msg(21));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(da("semana-").length, 0);
    soltar(); await lendo;
    await m.conferirSemana(em(27, 19, 30)); await m.conferirSemana(em(28, 9));
    const [feito, ...resto] = da("semana-");
    assert.deepEqual([feito.id, feito.de, resto.length, m.estado().mensagens.at(-1)!.id], ["semana-2026-12-27", "cortana", 0, "semana-2026-12-27"]);
    assert.match(feito.texto, /### Agenda\nNenhum compromisso\./);
    assert.equal(pedidos.length, antes + 1); // só a pergunta chamou o Claude

    // Na semana seguinte, a leitura quebra de vez perto do fim do prazo: a falha aparece.
    script("import sys; sys.exit('quebrou')");
    await m.conferirSemana(em(4, 11, 55, 0, 2027));
    await m.conferirSemana(em(4, 11, 58, 0, 2027));
    assert.deepEqual(da("semana-2027").map((x) => [x.id, x.de, x.texto]), [["falha-semana-2027-1-3", "aviso", "O resumo da semana falhou: quebrou"]]);
    assert.equal(JSON.parse(readFileSync(`${pasta}/dados/semana.json`, "utf-8")).feito, true);
  } finally { delete process.env.CORTANA_SCRIPTS; espera = Promise.resolve(); }
});

test("para se aparecer uma ferramenta que não é nossa", async () => {
  ferramentas = ["Bash"];
  await chamar("/motor/mensagem", msg(5)); await terminar();
  assert.match(m.estado().mensagens.at(-1)!.texto, /parei por segurança/);
  ferramentas = [];
});

const texto = (t: string) => ({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
const doClaude = (error: string, result: string) => [{ type: "assistant", error, message: { content: [] } }, { ...resultado, is_error: true, result }];
const ultimas = (n: number) => m.estado().mensagens.slice(-n).map((x) => x.texto);

test("sem internet, desiste logo e deixa tentar de novo sem repetir a pergunta", async () => {
  const semRede = (attempt: number) => ({ type: "system", subtype: "api_retry", attempt, max_retries: 10, retry_delay_ms: 500, error_status: null, error: "unknown" });
  quebra = [texto("Come"), ...[1, 2, 3, 4, 5, 6, 7].map(semRede), resultado];
  await chamar("/motor/mensagem", msg(30, "explica torque")); await terminar();
  assert.deepEqual(ultimas(3), ["explica torque", "Come", "Não consegui responder: estou sem internet. Enquanto isso, só as tarefas e os vencimentos funcionam."]);
  assert.equal(await codigo("/motor/repetir", { id: "mensagem-1" }), 410); // não é a última
  const antes = m.estado().mensagens.length;
  assert.equal(await codigo("/motor/repetir", { id: "mensagem-30" }), 202); await terminar();
  assert.deepEqual([ultimas(2), m.estado().mensagens.length], [["explica torque", "oi"], antes - 1]);
  assert.match(pedidos.at(-1).prompt, /explica torque$/);
  assert.equal(await codigo("/motor/repetir", { id: "mensagem-30" }), 410); // já respondida
});

test("a falha diz o motivo em português", async () => {
  const volta = new Date(); volta.setHours(23, 30, 0, 0);
  const casos: [any[], RegExp][] = [
    [[{ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: volta.getTime() / 1000 } }, ...doClaude("rate_limit", "You've hit your limit")], /limite do seu plano do Claude acabou por agora\. Volta às 23:30\.$/],
    [doClaude("authentication_failed", "Invalid API key"), /rode: claude auth login$/],
    [doClaude("overloaded", "API Error: 529"), /servidores do Claude estão cheios/],
    [doClaude("unknown", "API Error: Can't reach the API server (EAI_AGAIN)"), /estou sem internet/],
    [doClaude("unknown", "API Error: coisa nova"), /: coisa nova$/],
  ];
  for (const [saida, esperado] of casos) {
    quebra = saida;
    await chamar("/motor/mensagem", { id: crypto.randomUUID(), texto: "oi?" }); await terminar();
    assert.match(m.estado().mensagens.at(-1)!.texto, esperado);
  }
});

test("o arquivo só é largado quando a culpa pode ser dele", async () => {
  const anexar = (id: string) => chamar("/motor/anexo", { id, texto: "resume", nome: "a.txt", dados: Buffer.from("texto do arquivo").toString("base64") });
  const comArquivo = async () => { let c: any; for await (const x of pedidos.at(-1).prompt) c = x.message.content; return c[0].source.data; };
  quebra = doClaude("overloaded", "API Error: 529");
  await anexar("com-arquivo-1"); await terminar();
  assert.doesNotMatch(m.estado().mensagens.at(-1)!.texto, /outra vez/);
  await chamar("/motor/repetir", { id: "com-arquivo-1" }); await terminar();
  assert.equal(await comArquivo(), "texto do arquivo");
  quebra = doClaude("invalid_request", "API Error: 400 The PDF specified was not valid.");
  await anexar("com-arquivo-2"); await terminar();
  assert.match(m.estado().mensagens.at(-1)!.texto, /Para perguntar de novo sobre "a\.txt", anexe o arquivo outra vez/);
});

test("conversas: guarda, procura, volta a uma antiga e apaga", async () => {
  const lista = async (busca = "") => JSON.parse((await chamar(`/motor/conversas?busca=${encodeURIComponent(busca)}`)).texto);
  const primeira = m.estado().mensagens[0].id;
  assert.equal(await codigo("/motor/nova", {}), 200);
  assert.equal(m.estado().mensagens.length, 0);
  assert.equal(await codigo("/motor/nova", {}), 200); // vazia: não vira uma antiga
  await chamar("/motor/mensagem", msg(40, "Qual a cotação do dólar?")); await terminar();
  await chamar("/motor/nova", {});
  const todas = await lista();
  assert.deepEqual(todas.map((c: any) => c.titulo), ["Qual a cotação do dólar?", "olá"]);
  assert.deepEqual((await lista("COTACAO")).map((c: any) => [c.titulo, c.trecho]), [["Qual a cotação do dólar?", "Qual a cotação do dólar?"]]);
  assert.deepEqual(await lista("nada disso"), []);
  await chamar("/motor/mensagem", msg(41, "conversa do meio")); await terminar();
  assert.equal(await codigo("/motor/conversas/abrir", { id: todas[1].id }), 200);
  assert.equal(m.estado().mensagens[0].id, primeira);
  assert.deepEqual((await lista()).map((c: any) => c.titulo), ["conversa do meio", "Qual a cotação do dólar?"]);
  assert.equal(await codigo("/motor/conversas/apagar", { id: todas[0].id }), 200);
  assert.deepEqual((await lista()).map((c: any) => c.titulo), ["conversa do meio"]);
  for (const id of [todas[0].id, "../perfil", ""]) assert.equal(await codigo("/motor/conversas/apagar", { id }), 410);
  assert.equal(await codigo("/motor/conversas", undefined, { host: "malvado.com" }), 403);
});

test("uma conversa danificada é posta de lado, e uma pergunta interrompida pode ser repetida", () => {
  const nova = (nome: string, conteudo: string) => {
    const dados = `${pasta}/${nome}/`;
    mkdirSync(dados); writeFileSync(`${dados}conversa.json`, conteudo);
    return { dados, mensagens: criarMotor({ portas: [], dados, motor: falso, openproject, sistema }).estado().mensagens };
  };
  for (const ruim of ["", "{\"mensagens\": [{", "[]"]) {
    const { dados, mensagens } = nova(`danificada-${ruim.length}`, ruim);
    assert.match(mensagens[0].texto, /estava danificado/);
    assert.equal(readdirSync(dados).filter((f) => f.startsWith("danificada-")).length, 1);
  }
  const pergunta = { id: "p", de: "voce", texto: "o que tenho hoje?", hora: 1 };
  const lembrete = { id: "tarefa-1-x", de: "aviso", texto: "Lembrete", hora: 2 };
  assert.deepEqual(nova("orfa", JSON.stringify({ sessao: "s", mensagens: [pergunta, lembrete] })).mensagens.map((x) => x.falha), [undefined, undefined, "leitura"]);
  assert.equal(nova("respondida", JSON.stringify({ mensagens: [pergunta, { id: "r", de: "cortana", texto: "nada", hora: 2 }, lembrete] })).mensagens.length, 3);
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

test("OpenProject liga e desliga pela tela", async () => {
  assert.equal(await codigo("/motor/openproject", { acao: "apagar" }), 400);
  assert.equal(await codigo("/motor/openproject", { acao: "desligar" }), 200);
  assert.equal(m.estado().openproject, "desligado");
  assert.equal(await codigo("/motor/openproject", { acao: "ligar" }), 200);
  assert.equal(m.estado().openproject, "ligando"); // a porta 9 não responde
});

test("os dados do computador só vão para a própria tela", async () => {
  const endereco = `http://localhost:${P1}/motor/sistema`;
  assert.equal((await fetch(endereco, { headers: { origin: "http://malvado.com" } })).status, 403);
  const leitor = (await fetch(endereco)).body!.getReader();
  assert.match(new TextDecoder().decode((await leitor.read()).value), /^data: \{"leitura":\{"cpu":7/);
  await leitor.cancel();
});

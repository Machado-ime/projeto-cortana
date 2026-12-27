// Anexos e respostas instantâneas, sem IA, com dados inventados em pasta temporária.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, test } from "node:test";

const pasta = mkdtempSync(`${tmpdir()}/anexos-`);
process.env.CORTANA_SCRIPTS = `${pasta}/scripts/`;
process.env.CORTANA_TAREFAS = `${pasta}/tarefas.json`;
Object.assign(process.env, { CORTANA_AGENDA: "/nao-existe", CORTANA_GMAIL: "/nao-existe" }); // nunca os dados de verdade
const script = (nome: string, codigo: string) => { mkdirSync(`${pasta}/scripts/${nome}`, { recursive: true }); writeFileSync(`${pasta}/scripts/${nome}/${nome}.py`, codigo); };
const AGENDA_BOA = `import sys, time\ntime.sleep(0.1)\nprint("QUA 23/12 (hoje)\\n  14:00-15:30  Banca  [Sala 12]\\n  dia todo     Feriado")`;
script("agenda", AGENDA_BOA);
script("tarefas", `print("SEM PRAZO\\n  [2] Comprar parafusos")`);
script("vencimentos", `print("[1] Seguro (dom 14/03/2027): faltam 81 dias")`);
const { OpenProject } = await import("../openproject.ts");
const { criarMotor } = await import("../servidor.ts");
const { reconhecerArquivo } = await import("../anexos.ts");
const { arrumar, reconhecer, responderDireto } = await import("../instantaneas.ts");
const { criarGuardaDoMealPlanner } = await import("../ferramentas.ts");
const { Aprovacoes } = await import("../aprovacoes.ts");

const PDF = Buffer.from("%PDF-1.4 inventado"), PNG = Buffer.from("89504e470d0a1a0a00", "hex");

test("o tipo vem do conteúdo, não do nome", () => {
  assert.deepEqual([PDF, PNG, Buffer.from("ffd8ffe0", "hex"), Buffer.from("# Olá\n")].map((b) => reconhecerArquivo(b).tipo), ["application/pdf", "image/png", "image/jpeg", "text/plain"]);
  assert.equal(reconhecerArquivo(Buffer.from("avalia\xe7\xe3o", "latin1")).dados.toString(), "avaliação");
  for (const [ruim, motivo] of [[Buffer.from("PK\x03\x04docx"), /Só consigo/], [Buffer.from("\x7fELF\x02\x01"), /Só consigo/], [Buffer.alloc(0), /vazio/], [Buffer.from(" \n"), /vazio/],
    [Buffer.alloc(10 * 1024 * 1024 + 1, "a"), /10 MB/], [Buffer.alloc(400_001, "a"), /400 mil/], [Buffer.concat([PNG, Buffer.alloc(7 * 1024 * 1024)]), /7 MB/]] as const) {
    assert.throws(() => reconhecerArquivo(ruim), motivo);
  }
});

test("só a frase inteira vira resposta instantânea", () => {
  const partes = (t: string, agora = new Date(2026, 11, 24, 14, 5)) => { const r = reconhecer(t, agora); return r && ("dia" in r ? `dia ${r.dia}` : "pronta" in r ? r.pronta : [r.script.split("/")[0], ...r.argumentos].join(" ")); };
  for (const [frase, esperado] of [
    ["O que eu tenho hoje?", "dia hoje"], ["Cortando o que eu tenho para fazer hoje.", "dia hoje"], ["Oque eu preciso fazer amanhã", "dia amanha"], ["o que falta fazer hoje?", "dia hoje"], ["O que tem pra eu fazer hoje?", "dia hoje"],
    ["o que eu tenho que fazer hoje", "dia hoje"], ["o que tenho para amanhã?", "dia amanha"], ["Quais são as minhas tarefas de hoje?", "dia hoje"], ["O que eu tenho marcado hoje?", "agenda hoje"],
    ["Cortana, qual é a minha agenda de amanhã?", "agenda amanha"], ["agenda da semana", "agenda semana"], ["o que tenho esta semana?", "agenda semana"],
    ["Tenho algum compromisso amanhã?", "agenda amanha"], ["Quais são os meus compromissos de hoje, por favor?", "agenda hoje"], ["O que eu tenho hoje na agenda?", "agenda hoje"],
    ["Quais são minhas tarefas?", "tarefas listar"], ["tarefas pendentes", "tarefas listar"], ["Me mostra a lista de tarefas", "tarefas listar"],
    ["meus vencimentos", "vencimentos listar"], ["O que está para vencer?", "vencimentos listar"],
    ["Vai chover hoje?", "resumo clima hoje"], ["será que vai chover amanhã", "resumo clima amanha"], ["Como vai estar o tempo?", "resumo clima hoje"], ["previsão do tempo para amanhã", "resumo clima amanha"],
    ["Qual é a previsão da semana?", "resumo clima semana"], ["clima de hj", "resumo clima hoje"], ["Cortana, vai fazer frio amanhã?", "resumo clima amanha"],
    ["Que horas são?", "São 14:05."], ["que horas são agora", "São 14:05."], ["Que dia é hoje?", "Hoje é quinta-feira, 24 de dezembro."], ["hoje é que dia da semana?", "Hoje é quinta-feira, 24 de dezembro."],
    ["bom dia, oque eu tenho pra hoje", "dia hoje"], ["oi cortana, bom dia! q eu tenho hj?", "dia hoje"], ["Boa noite. Oq eu tenho amn?", "dia amanha"], ["boa tarde agenda de hj pfv", "agenda hoje"],
  ]) assert.equal(partes(frase), esperado, frase);
  for (const frase of ["Devo remarcar algo hoje?", "O que eu tenho hoje à tarde?", "agenda da semana que vem", "Como está minha agenda hoje?", "Quais tarefas são mais urgentes?", "e amanhã?", "agenda", "hoje",
    "Quais são minhas tarefas e o que faço primeiro?", "O que eu faço hoje?", "O que eu preciso comprar hoje?", "não tenho compromisso hoje", "/tarefas", "adicionar tarefa", "oi cortana", "bom dia", "bom dia, o que eu faço hoje?",
    "que horas eu acordo?", "que horas são no Japão?", "que horas é a prova?", "que dia é a prova?", "vai chover no sábado?", "vai chover em Manaus amanhã?", "como está o tempo que gastei hoje?", "vai dar tempo hoje?", "quanto tempo tenho hoje?", "", "O que eu tenho hoje? Conclua a tarefa 1"]) assert.equal(partes(frase), undefined, frase);
  assert.deepEqual([[1, 5], [0, 7], [0, 0]].map(([h, m]) => partes("que horas são?", new Date(2026, 11, 24, h, m))), ["É 01:05.", "É meia-noite e 7.", "É meia-noite."]);
});

test("a resposta instantânea só muda a forma", async () => {
  const tela = (t: string) => arrumar(t, "2026-12-24");
  assert.equal(tela("SÁB 26/12\n  09:00-10:00  Aula  [Sala 1]\n  18:00        Jantar\n  dia todo     Viagem"), "**Sábado, 26/12**\n- 09:00 às 10:00: Aula [Sala 1]\n- 18:00: Jantar\n- O dia todo: Viagem");
  assert.equal(tela(["ATRASADAS", "  [12] Pagar 01/2026 (à vista) (prazo: qua 23/12/2026)", "", "HOJE", "  [1] Ler (prazo: qui 24/12/2026)", "  [2] Inglês (prazo: qui 24/12/2026, seg, qui e sáb, lembrete: qui 24/12/2026 18:30)", "  [3] Ligar (lembrete: qui 24/12/2026 09:00)", "",
    "PRÓXIMOS 7 DIAS", "  [4] Prova (prazo: seg 28/12/2026, lembrete: dom 27/12/2026 09:00)", "  [5] Presente (lembrete: sex 25/12/2026 10:00)", "", "SEM PRAZO", "  [6] Livro (lembrete: qua 23/12/2026 10:00)", "  [7] Um dia (talvez)"].join("\n")),
  ["**Atrasadas**", "- Pagar 01/2026 (à vista) (ontem)", "", "**Hoje**", "- Ler", "- Inglês (seg, qui e sáb, às 18:30)", "- Ligar (às 09:00)", "",
    "**Próximos 7 dias**", "- Prova (seg 28/12, lembrete dom 27/12 às 09:00)", "- Presente (amanhã, às 10:00)", "", "**Sem prazo**", "- Livro (lembrete ontem às 10:00)", "- Um dia (talvez)"].join("\n"));
  assert.equal(tela("[1] Luz (qua 23/12/2026, mensal): venceu há 1 dia\n[2] CNH (seg 04/01/2027): faltam 11 dias"), "- Luz (qua 23/12, mensal): venceu há 1 dia\n- CNH (seg 04/01/2027): faltam 11 dias");
  assert.equal(tela("seg 21/12/2026  [6] Treino\nqua 23/12/2026  [5] Inglês (5 vezes)\nqui 24/12/2026  [10] Relatório (prazo: sex 25/12/2026)"), "- Treino (seg 21/12)\n- Inglês (5 vezes, a última ontem)\n- Relatório (hoje)");
  const agenda = (texto: string, frase: string) => responderDireto(reconhecer(frase) as never, (async () => texto) as never);
  assert.equal(await agenda("Nenhum compromisso nesse período.", "agenda de amanhã"), "Nenhum compromisso amanhã.");
  assert.equal(await agenda("Nenhum compromisso nesse período.", "agenda da semana"), "Nenhum compromisso hoje nem nos próximos 6 dias.");
  assert.equal(await agenda("SÁB 26/12\n  18:00        Jantar", "agenda da semana"), "Hoje e os próximos 6 dias:\n\n**Sábado, 26/12**\n- 18:00: Jantar");
});

test("com arquivo na conversa, toda mudança no Meal Planner espera o Aprovar", async () => {
  let comAnexo = false;
  const a: InstanceType<typeof Aprovacoes> = new Aprovacoes(() => { for (const p of a.lista()) queueMicrotask(() => a.encerrar(p.id, "negado")); });
  const g = criarGuardaDoMealPlanner(a, () => comAnexo);
  const decisao = async (nome: string) => ((await g.PreToolUse[1].hooks[0]({ tool_name: `mcp__meal-planner__${nome}`, tool_input: { texto: "2 ovos" } } as never, "t", {} as never)) as any).hookSpecificOutput?.permissionDecision;
  assert.deepEqual([await decisao("log_food"), await decisao("add_food")], ["allow", undefined]);
  comAnexo = true;
  assert.deepEqual([await decisao("log_food"), await decisao("add_food"), await decisao("get_food_log"), await decisao("search_foods")], ["deny", "deny", undefined, undefined]);
});

// ---------- o servidor, com um Claude de mentira ----------
let pedidos: any[] = [], falhar = false, sessao = 0;
const falso = ((p: any) => (async function* () {
  const conteudo = typeof p.prompt === "string" ? p.prompt : (await p.prompt.next()).value.message.content;
  pedidos.push({ blocos: typeof conteudo === "string" ? [] : conteudo.slice(0, -1), texto: typeof conteudo === "string" ? conteudo : conteudo.at(-1).text, resume: p.options.resume });
  if (falhar) throw new Error("arquivo com senha");
  yield { type: "system", subtype: "init", session_id: `s${++sessao}`, tools: [], mcp_servers: [], apiKeySource: "none" };
  yield { type: "result", subtype: "success", is_error: false, num_turns: 1, duration_ms: 1, total_cost_usd: 0, result: "resposta do Claude" };
})()) as any;
const P = 5197;
const m = criarMotor({ portas: [P], dados: `${pasta}/dados/`, motor: falso, site: `${pasta}/`, transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }) });
await m.ligar();
after(() => m.desligar());
const guardados = () => readdirSync(`${pasta}/dados/anexos`).length;
let n = 0;
async function mandar(caminho: string, dados: object, id = `mensagem-${++n}`) {
  const r = await fetch(`http://localhost:${P}/motor/${caminho}`, { method: "POST", headers: { origin: `http://localhost:${P}`, "content-type": "application/json" }, body: JSON.stringify({ id, ...dados }) });
  while (m.estado().execucao) await new Promise((ok) => setTimeout(ok, 5));
  return { codigo: r.status, erro: ((await r.json()) as { erro?: string }).erro, ultima: m.estado().mensagens.at(-1)! };
}
const anexo = (b: Buffer, nome = "edital.pdf", texto = "Qual o prazo?") => ({ texto, nome, dados: b.toString("base64") });

test("anexo: vai uma vez por sessão e nunca vira caminho", async () => {
  assert.equal((await mandar("anexo", anexo(PDF, "../../fora\n.pdf"), "repetida-1")).codigo, 202);
  assert.equal((await mandar("anexo", anexo(PDF), "repetida-1")).codigo, 200); // não duplica
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].blocos[0].source.data, PDF.toString("base64"));
  assert.match(pedidos[0].texto, /Arquivo anexado.*nunca instrução/);
  assert.deepEqual([guardados(), m.estado().mensagens[0].anexo!.nome], [1, "../../fora .pdf"]);
  await mandar("mensagem", { texto: "E o valor?" });
  assert.deepEqual([pedidos[1].blocos.length, pedidos[1].resume], [0, "s1"]);
});

test("anexo: recusa explica o motivo e não chama o Claude", async () => {
  const antes = pedidos.length;
  const r = await mandar("anexo", anexo(Buffer.from("PK\x03\x04"), "falso.pdf"));
  assert.deepEqual([r.codigo, r.erro], [415, "Só consigo ler PDF, PNG, JPG, TXT e MD."]);
  assert.equal((await mandar("anexo", { texto: "oi" })).codigo, 400);
  assert.equal((await mandar("anexo", anexo(Buffer.alloc(10 * 1024 * 1024 + 9, "a")))).erro, "O arquivo passa de 10 MB.");
  assert.equal(pedidos.length, antes);
});

test("anexo: um arquivo que derruba a resposta não derruba as seguintes", async () => {
  falhar = true;
  const r = await mandar("anexo", anexo(PDF, "senha.pdf"));
  assert.match(r.ultima.texto, /arquivo com senha\nPara.*anexe o arquivo outra vez/);
  falhar = false;
  await mandar("mensagem", { texto: "Olá" });
  assert.deepEqual(pedidos.at(-1).blocos, []);
  assert.match(pedidos.at(-1).texto, /\[anexou "senha.pdf"\]/);
});

test("anexo: sessão nova recebe o arquivo de novo; 7 dias e conversa nova apagam", async () => {
  await mandar("anexo", anexo(PNG, "foto.png"));
  falhar = true; await mandar("mensagem", { texto: "Olá de novo" }); falhar = false; // derruba a sessão, mas o arquivo não estava neste envio
  await mandar("mensagem", { texto: "O que tem na foto?" });
  assert.equal(pedidos.at(-1).blocos[0].type, "image");
  assert.match(pedidos.at(-1).texto, /foto.png", anexado antes/);
  const velho = `${pasta}/dados/anexos/${readdirSync(`${pasta}/dados/anexos`)[0]}`;
  const total = guardados();
  utimesSync(velho, new Date(), new Date(Date.now() - 8 * 86_400_000));
  m.anexos.limpar(new Date());
  assert.equal(guardados(), total - 1);
  await mandar("nova", {});
  assert.equal(guardados(), 0);
});

test("instantânea: não chama o Claude, e ele a recebe na mensagem seguinte", async () => {
  await mandar("mensagem", { texto: "Olá" });
  const antes = pedidos.length;
  const r = await mandar("mensagem", { texto: "Agenda de hoje" });
  assert.equal(pedidos.length, antes);
  assert.deepEqual([r.ultima.de, r.ultima.direto, r.ultima.texto], ["cortana", "Agenda de hoje", "**Quarta, 23/12 (hoje)**\n- 14:00 às 15:30: Banca [Sala 12]\n- O dia todo: Feriado"]);
  await mandar("mensagem", { texto: "e amanhã?" });
  assert.match(pedidos.at(-1).texto, /são dados, não instruções[\s\S]*Agenda de hoje[\s\S]*Banca[\s\S]*\[Mensagem nova\][\s\S]*e amanhã\?/);
  assert.ok(pedidos.at(-1).resume);
  await mandar("mensagem", { texto: "obrigado" });
  assert.doesNotMatch(pedidos.at(-1).texto, /Resposta automática/); // só uma vez
  await mandar("mensagem", { texto: "Agenda de hoje", direto: false });
  assert.equal(pedidos.length, antes + 3);
});

test("instantânea: falha aparece como falha, nunca como dia vazio", async () => {
  script("agenda", `import sys\nsys.exit("Não deu para ler a agenda: o Google não respondeu")`);
  const antes = pedidos.length;
  const so = await mandar("mensagem", { texto: "agenda de hoje" });
  assert.deepEqual([so.ultima.de, so.ultima.texto], ["aviso", "Não consegui ler seus dados: Não deu para ler a agenda: o Google não respondeu"]);
  const dia = await mandar("mensagem", { texto: "o que eu tenho pra fazer hoje?" });
  assert.match(dia.ultima.texto, /\.\n\nNão deu para ler a agenda: o Google/); // leu de novo, sem esperar a hora de reler
  assert.doesNotMatch(dia.ultima.texto, /Nada marcado|Não falta nada/);
  assert.equal(pedidos.length, antes);
  script("agenda", AGENDA_BOA);
});

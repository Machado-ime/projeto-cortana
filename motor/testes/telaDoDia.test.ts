// O painel Tarefas, com a lista de verdade em pasta temporária e uma Nutrição de mentira.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { after, beforeEach, test } from "node:test";
import type { DiaNaTela, Roteiro, Tarefa } from "../../frontend/src/motor/tarefas.ts";
import { Dia } from "../dia.ts";
import { rodar, TAREFAS } from "../ferramentas.ts";
import { VENCIMENTOS } from "../lembretes.ts";
import { OpenProject } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";
import { Anotador, lerRefeicoes } from "../refeicoes.ts";
import { diaEmTexto, lerODia } from "../telaDoDia.ts";

const pasta = `${mkdtempSync(`${tmpdir()}/tela-`)}/`;
Object.assign(process.env, { CORTANA_TAREFAS: `${pasta}tarefas.json`, CORTANA_VENCIMENTOS: `${pasta}vencimentos.json`, CORTANA_AGENDA: "/nao-existe", CORTANA_GMAIL: "/nao-existe", MEAL_PLANNER_SEGREDOS: pasta }); // nunca os dados de verdade
writeFileSync(`${pasta}cortana.token`, "segredo\n");
beforeEach(() => writeFileSync(process.env.CORTANA_TAREFAS!, "[]"));
const AGORA = new Date(2026, 11, 24, 9, 0);
const evento = (dia: string, inicio: string | null, fim: string | null, titulo: string, livre = !inicio) => ({ dia, inicio, fim, titulo, lugar: "", livre });
const agenda = (eventos: unknown[] | Error) => new Dia((async () => { if (eventos instanceof Error) throw eventos; return JSON.stringify(eventos); }) as never);
const semProjetos = { projetos: () => undefined };

let respostas: Record<string, unknown> = {};
const nutricao = createServer((req, res) => {
  const d = req.headers.authorization === "Bearer segredo" ? respostas[req.url!.split("/api/")[1]] : undefined;
  res.writeHead(d ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(d ?? { erro: "não há" }));
});
await new Promise<void>((ok) => nutricao.listen(0, "127.0.0.1", ok));
process.env.MEAL_PLANNER_PORTA = String((nutricao.address() as AddressInfo).port);
after(() => { nutricao.closeAllConnections(); nutricao.close(); });

test("junta tudo; os horários vão até a meia-noite e só entram os próximos 7 dias", async () => {
  await rodar(TAREFAS, ["adicionar", "Relatório", "--prazo=10/01/2030", "--lembrete=09/01/2030 18:00"]);
  const d = await lerODia({ dia: agenda([evento("2026-12-24", "20:00", "24:00", "Ceia"), evento("2026-12-25", null, null, "Natal"), evento("2026-12-31", "10:00", "11:00", "Longe")]), roteiros: { projetos: () => ({ em: 1, tarefas: [] }) }, refeicoes: async () => ({ falha: "x" }) }, AGORA);
  assert.deepEqual(d.agenda, { em: AGORA.getTime(), compromissos: [{ dia: "2026-12-24", de: "20:00", ate: "24:00", titulo: "Ceia" }, { dia: "2026-12-25", de: "00:00", ate: "24:00", titulo: "Natal", diaTodo: true, livre: true }] });
  const [t] = d.tarefas as Tarefa[];
  assert.deepEqual([d.hoje, t.descricao, t.prazo, t.lembrete, d.vencimentos, d.projetos, d.refeicoes], ["2026-12-24", "Relatório", "2030-01-10", "2030-01-09T18:00", [], { em: 1, tarefas: [] }, { falha: "x" }]);
});

test("o que não foi lido diz que não foi, sem derrubar o resto", async () => {
  for (const arquivo of [process.env.CORTANA_TAREFAS!, process.env.CORTANA_VENCIMENTOS!]) writeFileSync(arquivo, "{estragado");
  const d = await lerODia({ dia: agenda(new Error("sem internet")), roteiros: semProjetos }, AGORA);
  rmSync(process.env.CORTANA_VENCIMENTOS!);
  assert.deepEqual(d.agenda, { falha: "A agenda não foi lida: sem internet", compromissos: [] });
  for (const lista of [d.tarefas, d.vencimentos]) assert.match((lista as { falha: string }).falha, /danificado/);
  assert.equal(d.refeicoes, undefined);
});

test("o dia em texto traz só o que falta, com o plano, e nunca esconde uma falha", () => {
  const tarefa = (numero: number, descricao: string, mais: Partial<Tarefa> = {}): Tarefa => ({ numero, descricao, feita: false, prazo: null, volta: null, lembrete: null, repete: null, dias: null, ultimas: [], ...mais });
  const compromisso = (de: string, ate: string, titulo: string, dia = "2026-12-24") => ({ dia, de, ate, titulo });
  const passo = (numero: number, titulo: string, prazo: string | null, mais = {}) => ({ numero, titulo, projeto: "Braço", tipo: "Tarefa", estado: "Novo", inicio: null, prazo, progresso: 0, ...mais });
  const prato = (nome: string, oQue: string, dia = "2026-12-24") => ({ dia, nome, prato: oQue });
  const dados: DiaNaTela = {
    hoje: "2026-12-24", agenda: { em: AGORA.getTime(), compromissos: [compromisso("08:00", "09:00", "Aula"), compromisso("14:00", "15:30", "Banca [Sala 12]"), { ...compromisso("00:00", "24:00", "Recesso"), diaTodo: true, livre: true }, compromisso("20:00", "24:00", "Ceia", "2026-12-25")] },
    tarefas: [tarefa(1, "Relatório"), tarefa(2, "Pilhas", { prazo: "2026-12-23" }), tarefa(3, "Estudar", { prazo: "2026-12-24", repete: "todo dia", dias: [0, 1, 2, 3, 4, 5, 6] }), tarefa(4, "Pago", { feita: true }), tarefa(5, "Ler um dia")],
    vencimentos: [{ numero: 1, nome: "Luz", data: "2026-12-24", repete: "mensal", resolvido: false }],
    projetos: { em: 1, tarefas: [passo(7, "Garra", "2026-12-22"), passo(8, "Motor", "2026-12-24"), passo(9, "Um dia", null), passo(10, "Fase 1", "2026-12-24", { contem: true })] },
    refeicoes: { agora: "colação", hoje: [{ nome: "lanche", itens: ["Pão"] }], planejadas: [prato("jantar", "Omelete"), prato("almoço", "Frango"), prato("café da manhã", "Ovos"), prato("lanche", "Fruta"), prato("almoço", "Peixe", "2026-12-25")], metas: [] },
  };
  const plano = (estado: Roteiro["estado"]): Roteiro[] => [{ dia: "2026-12-24", estado, fora: [], avisos: [], blocos: [
    { id: "a", de: "10:00", ate: "11:00", titulo: "Relatório", tipo: "tarefa", tarefa: 1, passo: "abrir o arquivo" }, { id: "b", de: "16:00", ate: "17:00", titulo: "Motor", tipo: "projeto", projeto: 8, conflito: true }] }];
  assert.equal(diaEmTexto(dados, plano("aprovado"), "hoje", AGORA), ["Quinta-feira, 24 de dezembro: 1 de 6 feitas.", "O dia todo: Recesso.",
    "**Horários**\n- 10:00 às 11:00: Relatório. Comece por: abrir o arquivo\n- 14:00 às 15:30: Banca [Sala 12]\n- 16:00 às 17:00: Motor (um compromisso entrou neste horário)", "**Para hoje**\n- Luz (vence hoje)\n- Pilhas (atrasada, era ontem)",
    "**Projetos**\n- Garra (Braço, venceu ter 22/12)", "**Rotina**\n- Estudar", "**Refeições**\n- Almoço: Frango\n- Jantar: Omelete", "Há outra tarefa aberta, para outro dia ou sem data."].join("\n\n"));
  const proposto = diaEmTexto(dados, plano("proposta"), "hoje", AGORA);
  assert.match(proposto, /Motor \(Braço, até hoje\)[\s\S]*Há outras 2 tarefas abertas[\s\S]*\n\n\*\*Proposta de plano, esperando o seu sim em Tarefas\*\*\n- 10:00 às 11:00: Relatório\. Comece por: abrir o arquivo\n- 16:00 às 17:00: Motor[^\n]+$/);
  assert.doesNotMatch(proposto.split("**Proposta")[0], /Relatório|16:00/); // enquanto é proposta, não conta como horário
  assert.match(diaEmTexto(dados, plano("proposta"), "hoje", new Date(2026, 11, 24, 18, 0)), /Há uma proposta de plano esperando o seu sim, em Tarefas\.$/); // os horários dela já passaram
  const tarde = diaEmTexto({ ...dados, tarefas: [tarefa(2, "Ligar", { prazo: "2026-12-24", lembrete: "2026-12-24T13:30" })] }, plano("aprovado"), "hoje", new Date(2026, 11, 24, 14, 10));
  assert.match(tarde, /\*\*Horários\*\*\n- Agora, até 15:30: Banca \[Sala 12\]\n- 16:00 às 17:00: Motor[^\n]*\n\n\*\*Passou da hora\*\*\n- Relatório \(era às 10:00\)\n- Ligar \(era às 13:30\)\n\n/);
  const comSobra = diaEmTexto(dados, [...plano("aprovado"), { ...plano("aprovado")[0], dia: "2026-12-23", blocos: [{ id: "o", de: "09:00", ate: "10:00", titulo: "Lavar o carro", tipo: "outro" }] }], "hoje", AGORA);
  assert.match(comSobra, /atrasada, era ontem\)\n\n\*\*Ficou de ontem\*\*\n- Lavar o carro\n\n\*\*Projetos/);
  const amanha = diaEmTexto({ ...dados, projetos: undefined }, [], "amanha", AGORA);
  assert.equal(amanha, ["Sexta-feira, 25 de dezembro: 1 para fazer.", "**Horários**\n- 20:00 às 24:00: Ceia", "**Rotina**\n- Estudar", "**Refeições**\n- Almoço: Peixe", "Há outras 3 tarefas abertas, para outro dia ou sem data.", "Ainda não há plano para amanhã. Diga \"me organiza\", e eu monto."].join("\n\n"));
  const vazio: DiaNaTela = { hoje: dados.hoje, agenda: { em: AGORA.getTime(), compromissos: [] }, tarefas: [] };
  assert.match(diaEmTexto(vazio, [], "hoje", AGORA), /^Quinta-feira, 24 de dezembro\.\n\nNada marcado\.\n\nAinda não há plano/);
  assert.match(diaEmTexto({ ...vazio, tarefas: [tarefa(4, "Pago", { feita: true })] }, [], "hoje", AGORA), /dezembro: tudo feito\.\n\nAinda/);
  assert.match(diaEmTexto(vazio, [], "hoje", new Date(2026, 11, 24, 21, 0)), /Nada marcado\.\n\nDiga "me organiza", e eu monto o dia de amanhã\.$/); // à noite, planejar hoje já não serve
  assert.match(diaEmTexto({ ...vazio, agenda: { em: AGORA.getTime() - 600_000, compromissos: [] } }, [], "hoje", AGORA), /A agenda é a das 08:50: agora não deu para ler de novo\./);
  const falhou = diaEmTexto({ ...vazio, agenda: { falha: "A agenda não foi lida", compromissos: [] }, tarefas: { falha: "danificado" }, refeicoes: { falha: "desligada" } }, [], "hoje", AGORA);
  assert.match(falhou, /^Quinta[^\n]+\n\nA agenda não foi lida\n\nA lista de tarefas não foi lida: danificado\n\nAs refeições não foram lidas: desligada/);
  assert.doesNotMatch(falhou, /Nada marcado/);
});

test("refeições: o comido hoje, o planejado nas duas semanas, e a Nutrição desligada é dita", async () => {
  const total = { kcal: 500, proteina: 30, faltam: { proteina: 1 } };
  const semana = (id: number, data: string) => ({ refeicoes: [{ id, data, tipo: "jantar", nome: "Omelete" }] });
  respostas = {
    "registro?data=2026-12-24": { agora: "colação", itens: 2, total, metas: [{ nutriente: "proteina", texto: "faltam até 90 g", situacao: "falta", minimo: 120 }], refeicoes: [{ refeicao: "café da manhã", itens: [{ nome: "Pão" }, { nome: "Ovo" }] }, { refeicao: "almoço", itens: [] }] },
    "plano?semana=2026-12-24": semana(1, "2026-12-26"), "plano?semana=2026-12-30": semana(1, "2026-12-26"),
  };
  assert.deepEqual(await lerRefeicoes(["2026-12-24", "2026-12-26", "2026-12-30"]), {
    agora: "colação", hoje: [{ nome: "café da manhã", itens: ["Pão", "Ovo"] }, { nome: "almoço", itens: [] }], planejadas: [{ dia: "2026-12-26", nome: "jantar", prato: "Omelete" }],
    total: { kcal: 500, proteina: 30, faltam: true }, metas: [{ nutriente: "proteina", texto: "faltam até 90 g", situacao: "falta" }],
  });
  respostas = { "registro?data=2026-12-24": { agora: "ceia", itens: 0, total: {}, metas: [], refeicoes: [] } };
  assert.deepEqual(await lerRefeicoes(["2026-12-24"]), { agora: "ceia", hoje: [], planejadas: [], metas: [] }); // sem semana planejada
  const porta = process.env.MEAL_PLANNER_PORTA;
  process.env.MEAL_PLANNER_PORTA = "1";
  assert.deepEqual(await lerRefeicoes(["2026-12-24"]), { falha: "A Nutrição está desligada ou não respondeu." });
  await assert.rejects(new Anotador().entender("1 ovo", "ceia"), /desligada/);
  process.env.MEAL_PLANNER_PORTA = porta;
});

test("anotar uma refeição: mostra o que entendeu, e só grava o que mostrou, uma vez", async () => {
  const a = new Anotador(), item = (mais = {}) => ({ refeicao: "almoço", nome: "Ovo", texto: "2 unidades (100 g)", kcal: 145.6, ...mais });
  respostas = { "registro/frase": { precisa_confirmar: true, codigo: "abc", avisos: ["Em \"x\", não considerei \"y\"."], efeito_previsto: { data: "2026-12-23", itens: [item(), item({ refeicao: "jantar", nome: "Pão", kcal: null })] } }, "pendencias/abc/confirmar": { efetivado: true } };
  assert.deepEqual(await a.entender("2 ovos e pão no jantar", "almoço", "2026-12-24"), { codigo: "abc", notas: ["Em \"x\", não considerei \"y\"."],
    itens: ["Ovo, 2 unidades (100 g), 146 kcal (ontem)", "Pão, 2 unidades (100 g), sem valor de calorias (Jantar, ontem)"] });
  await assert.rejects(a.gravar("outro"), /não vale mais/); // um pedido da conversa não é aprovado por aqui
  await a.gravar("abc");
  await assert.rejects(a.gravar("abc"), /já foi gravado/);
  respostas = { "registro/frase": { registrado: false, perguntas: [{ pergunta: "Quanto de Banana?" }] } };
  assert.deepEqual(await a.entender("banana", "almoço"), { itens: [], notas: ["Quanto de Banana?"] });
  respostas = { "registro/frase": { registrado: false, perguntas: [] } };
  assert.deepEqual((await a.entender("oi", "almoço")).notas, ["Não achei nenhum alimento nessa frase."]);
  respostas = {};
  await assert.rejects(a.entender("oi", "almoço"), /^Error: não há$/); // a recusa da Nutrição chega como veio
});

test("repetir uma refeição: grava o mesmo de outro dia, só se hoje ainda está vazia", async () => {
  const a = new Anotador(), ovo = { codigo: "taco:1", nome: "Ovo", quantidade: 2, medida: "unidade", kcal: 146 }, dia = (itens: object[], anterior: object | null = null) => ({ agora: "almoço", itens: itens.length, total: {}, metas: [], refeicoes: [{ refeicao: "almoço", itens, anterior }] });
  const antes = { data: "2026-12-22", itens: ["Ovo"], total: { kcal: 146, faltam: {} } };
  respostas = { registro: dia([]), "registro?data=2026-12-22": dia([ovo]), "registro?data=2026-12-24": dia([], antes), "pendencias/xyz/confirmar": { efetivado: true } };
  const lidas = await lerRefeicoes(["2026-12-24"]);
  assert.ok(!("falha" in lidas));
  assert.deepEqual(lidas.anteriores, [{ nome: "almoço", dia: "2026-12-22", itens: ["Ovo"], kcal: 146, codigo: "igual:2026-12-22:almoço" }]);
  await assert.rejects(a.gravar("igual:2026-12-22:jantar"), /não achei essa refeição/);
  respostas.registro = { ...dia([]), codigo: "xyz" };
  await a.gravar("igual:2026-12-22:almoço");
  respostas.registro = dia([ovo]);
  await assert.rejects(a.gravar("igual:2026-12-22:almoço"), /já tem algo anotado/);
});

test("no motor: ler, mudar e fazer hoje pela tela", async () => {
  const m = criarMotor({ portas: [5193], dados: `${mkdtempSync(`${tmpdir()}/tela-`)}/`, motor: (() => { throw new Error("não deveria chamar o Claude"); }) as never, transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }), mealPlanner: "/nao-existe" });
  await m.ligar();
  try {
    const site = "http://localhost:5193", hoje = new Date().toLocaleDateString("en-CA");
    const amanha = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA");
    const clicar = (caminho: string, dados: unknown, origin = site) => fetch(`${site}/motor/${caminho}`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(dados) }).then((r) => r.status);
    assert.deepEqual([await clicar("tarefa", { acao: "adicionar", descricao: "Ler", prazo: hoje }), await clicar("tarefa", { acao: "adicionar", descricao: "Ler", prazo: hoje }, "http://outro.site"), await clicar("tarefa", { acao: "concluir", numero: 9 })], [200, 403, 409]);
    const d = await fetch(`${site}/motor/dia`).then((r) => r.json());
    assert.deepEqual([d.hoje, d.tarefas.map((t: Tarefa) => t.descricao), typeof d.agenda.falha, d.refeicoes], [hoje, ["Ler"], "string", undefined]);
    const abrir = (caminho: string) => fetch(`${site}/motor/${caminho}`).then((r) => r.json());
    assert.deepEqual((await abrir("ligacoes")).map((x: { nome: string; atencao?: true }) => [x.nome, x.atencao]), [["Agenda", true], ["E-mail", undefined], ["Projetos", undefined], ["Celular", undefined]]);
    assert.equal(await abrir("projetos"), null); // ainda sem cópia
    await rodar(VENCIMENTOS, ["adicionar", "--repete=mensal", "Luz", "hoje"]);
    const vencem = async () => (await fetch(`${site}/motor/dia`).then((r) => r.json())).vencimentos, luz = { numero: 1, data: hoje };
    m.avisos.avisar({ id: `vencimento-1-${hoje}/0`, tipo: "vencimento", numero: 1, texto: "Luz" });
    assert.deepEqual([await clicar("vencimento", { ...luz, acao: "resolver" }), (await vencem())[0].resolvido, m.avisos.naoLidos()], [200, true, []]);
    assert.deepEqual([await clicar("vencimento", { ...luz, acao: "resolver" }), await clicar("vencimento", { ...luz, acao: "reabrir" }), (await vencem())[0].resolvido], [409, 200, false]);
    for (const ruim of [{ ...luz, acao: "remover" }, { ...luz, acao: "resolver", data: "--x" }, { ...luz, acao: "resolver", numero: "1" }]) assert.equal(await clicar("vencimento", ruim), 400);
    assert.equal(await clicar("vencimento", { ...luz, acao: "resolver" }, "http://outro.site"), 403);
    assert.equal(await clicar("mensagem", { id: "pergunta-1", texto: "O que eu tenho que fazer hoje?" }), 202);
    while (m.estado().execucao) await new Promise((ok) => setTimeout(ok, 20));
    assert.match(m.estado().mensagens.at(-1)!.texto, /: 2 para fazer\.\n\nA agenda ainda não foi configurada[\s\S]*\*\*Para hoje\*\*\n- Luz \(vence hoje\)\n- Ler\n/);
    assert.equal(await clicar("refeicao", { texto: "1 ovo", refeicao: "almoço" }), 409); // sem a Nutrição instalada
    const incluir = (mais: object) => clicar("roteiro", { acao: "incluir", dia: amanha, minutos: 30, ...mais });
    assert.deepEqual([await incluir({}), await incluir({ tarefa: 1, projeto: 2 }), await incluir({ tarefa: 1, minutos: 5 }), await incluir({ tarefa: 1 }), await incluir({ tarefa: 1 })], [400, 400, 400, 200, 409]);
    assert.deepEqual(m.estado().roteiros.map((r) => [r.estado, r.blocos[0].titulo, r.blocos[0].de]), [["aprovado", "Ler", "08:00"]]);
  } finally { m.desligar(); }
});

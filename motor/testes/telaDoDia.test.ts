// O painel Tarefas, com a lista de verdade em pasta temporária e uma Nutrição de mentira.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { after, beforeEach, test } from "node:test";
import type { Tarefa } from "../../frontend/src/motor/tarefas.ts";
import { Dia } from "../dia.ts";
import { rodar, TAREFAS } from "../ferramentas.ts";
import { VENCIMENTOS } from "../lembretes.ts";
import { OpenProject } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";
import { lerODia, lerRefeicoes } from "../telaDoDia.ts";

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
  assert.deepEqual(d.agenda, { falha: "sem internet", compromissos: [] });
  for (const lista of [d.tarefas, d.vencimentos]) assert.match((lista as { falha: string }).falha, /danificado/);
  assert.equal(d.refeicoes, undefined);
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
  process.env.MEAL_PLANNER_PORTA = porta;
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
    await rodar(VENCIMENTOS, ["adicionar", "--repete=mensal", "Luz", "hoje"]);
    const vencem = async () => (await fetch(`${site}/motor/dia`).then((r) => r.json())).vencimentos, luz = { numero: 1, data: hoje };
    m.avisos.avisar({ id: `vencimento-1-${hoje}/0`, tipo: "vencimento", numero: 1, texto: "Luz" });
    assert.deepEqual([await clicar("vencimento", { ...luz, acao: "resolver" }), (await vencem())[0].resolvido, m.avisos.naoLidos()], [200, true, []]);
    assert.deepEqual([await clicar("vencimento", { ...luz, acao: "resolver" }), await clicar("vencimento", { ...luz, acao: "reabrir" }), (await vencem())[0].resolvido], [409, 200, false]);
    for (const ruim of [{ ...luz, acao: "remover" }, { ...luz, acao: "resolver", data: "--x" }, { ...luz, acao: "resolver", numero: "1" }]) assert.equal(await clicar("vencimento", ruim), 400);
    assert.equal(await clicar("vencimento", { ...luz, acao: "resolver" }, "http://outro.site"), 403);
    const incluir = (mais: object) => clicar("roteiro", { acao: "incluir", dia: amanha, minutos: 30, ...mais });
    assert.deepEqual([await incluir({}), await incluir({ tarefa: 1, projeto: 2 }), await incluir({ tarefa: 1, minutos: 5 }), await incluir({ tarefa: 1 }), await incluir({ tarefa: 1 })], [400, 400, 400, 200, 409]);
    assert.deepEqual(m.estado().roteiros.map((r) => [r.estado, r.blocos[0].titulo, r.blocos[0].de]), [["aprovado", "Ler", "08:00"]]);
  } finally { m.desligar(); }
});

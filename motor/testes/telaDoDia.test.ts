// O painel Tarefas, com a lista de verdade em pasta temporária e uma Nutrição de mentira.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { after, beforeEach, test } from "node:test";
import type { Tarefa } from "../../frontend/src/motor/tarefas.ts";
import { Dia } from "../dia.ts";
import { OpenProject } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";
import { lerODia, lerRefeicoes, mudarTarefa } from "../telaDoDia.ts";

const pasta = `${mkdtempSync(`${tmpdir()}/tela-`)}/`;
Object.assign(process.env, { CORTANA_TAREFAS: `${pasta}tarefas.json`, CORTANA_AGENDA: "/nao-existe", CORTANA_GMAIL: "/nao-existe", MEAL_PLANNER_SEGREDOS: pasta }); // nunca os dados de verdade
writeFileSync(`${pasta}cortana.token`, "segredo\n");
beforeEach(() => writeFileSync(process.env.CORTANA_TAREFAS!, "[]"));
const AGORA = new Date(2026, 11, 24, 9, 0);
const evento = (dia: string, inicio: string | null, fim: string | null, titulo: string, livre = !inicio) => ({ dia, inicio, fim, titulo, lugar: "", livre });
const agenda = (eventos: unknown[] | Error) => new Dia((async () => { if (eventos instanceof Error) throw eventos; return JSON.stringify(eventos); }) as never);
const semProjetos = { projetos: () => undefined };
const plano = () => { const vistos: unknown[] = []; return { vistos, acompanhar: (...a: unknown[]) => void vistos.push(a) }; };

let respostas: Record<string, unknown> = {};
const nutricao = createServer((req, res) => {
  const d = req.headers.authorization === "Bearer segredo" ? respostas[req.url!.split("/api/")[1]] : undefined;
  res.writeHead(d ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(d ?? { erro: "não há" }));
});
await new Promise<void>((ok) => nutricao.listen(0, "127.0.0.1", ok));
process.env.MEAL_PLANNER_PORTA = String((nutricao.address() as AddressInfo).port);
after(() => { nutricao.closeAllConnections(); nutricao.close(); });

test("junta tudo; os horários vão até a meia-noite e só entram os próximos 7 dias", async () => {
  await mudarTarefa({ acao: "adicionar", descricao: "Relatório", prazo: "2030-01-10", lembrete: "2030-01-09T18:00" }, plano());
  const d = await lerODia({ dia: agenda([evento("2026-12-24", "20:00", "24:00", "Ceia"), evento("2026-12-25", null, null, "Natal"), evento("2026-12-31", "10:00", "11:00", "Longe")]), roteiros: { projetos: () => ({ em: 1, tarefas: [] }) }, refeicoes: async () => ({ falha: "x" }) }, AGORA);
  assert.deepEqual(d.agenda, { em: AGORA.getTime(), compromissos: [{ dia: "2026-12-24", de: "20:00", ate: "24:00", titulo: "Ceia" }, { dia: "2026-12-25", de: "00:00", ate: "24:00", titulo: "Natal", diaTodo: true, livre: true }] });
  const [t] = d.tarefas as Tarefa[];
  assert.deepEqual([d.hoje, t.descricao, t.prazo, t.lembrete, d.projetos, d.refeicoes], ["2026-12-24", "Relatório", "2030-01-10", "2030-01-09T18:00", { em: 1, tarefas: [] }, { falha: "x" }]);
});

test("o que não foi lido diz que não foi, sem derrubar o resto", async () => {
  writeFileSync(process.env.CORTANA_TAREFAS!, "{estragado");
  const d = await lerODia({ dia: agenda(new Error("sem internet")), roteiros: semProjetos }, AGORA);
  assert.deepEqual(d.agenda, { falha: "sem internet", compromissos: [] });
  assert.match((d.tarefas as { falha: string }).falha, /danificado/);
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

test("os cliques mudam a lista sem executar o texto, e o plano acompanha", async () => {
  const p = plano(), mudar = (d: object) => mudarTarefa(d, p);
  const ver = async () => ((await lerODia({ dia: agenda([]), roteiros: semProjetos }, new Date())).tarefas as Tarefa[]).map((t) => [t.numero, t.descricao, t.feita, t.prazo, t.lembrete, t.repete]);
  await mudar({ acao: "adicionar", descricao: "--prazo $(touch x)\nA", prazo: "2030-01-10", repete: "seg, qua e sex" });
  assert.deepEqual(await ver(), [[1, "--prazo $(touch x) A", false, "2030-01-11", null, "seg, qua e sex"]]); // dia 10 é quinta
  await mudar({ acao: "editar", numero: 1, repete: "não" });
  await mudar({ acao: "editar", numero: 1, descricao: "-B", prazo: "2030-02-01", lembrete: "2030-01-31T08:30" });
  await mudar({ acao: "concluir", numero: 1 });
  assert.deepEqual(await ver(), [[1, "-B", true, "2030-02-01", "2030-01-31T08:30", null]]);
  await mudar({ acao: "reabrir", numero: 1 });
  await mudar({ acao: "editar", numero: 1, prazo: null, lembrete: null });
  assert.deepEqual(await ver(), [[1, "-B", false, null, null, null]]);
  await mudar({ acao: "apagar", numero: 1 });
  assert.deepEqual([await ver(), p.vistos], [[], [[1, { titulo: undefined }], [1, { titulo: "-B" }], [1, { feito: true }], [1, { feito: false }], [1, { titulo: undefined }], [1, { apagada: true }]]]);
  await assert.rejects(mudar({ acao: "concluir", numero: 1 }), /Não existe tarefa/);
  for (const ruim of [{ acao: "adicionar", descricao: " \n " }, { acao: "adicionar", descricao: "x".repeat(301) }, { acao: "editar", numero: 0 }, { acao: "editar", numero: 1, prazo: "amanhã" }, { acao: "listar" }, null]) await assert.rejects(mudarTarefa(ruim, p), /algum campo/);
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
    const incluir = (mais: object) => clicar("roteiro", { acao: "incluir", dia: amanha, minutos: 30, ...mais });
    assert.deepEqual([await incluir({}), await incluir({ tarefa: 1, projeto: 2 }), await incluir({ tarefa: 1, minutos: 5 }), await incluir({ tarefa: 1 }), await incluir({ tarefa: 1 })], [400, 400, 400, 200, 409]);
    assert.deepEqual(m.estado().roteiros.map((r) => [r.estado, r.blocos[0].titulo, r.blocos[0].de]), [["aprovado", "Ler", "08:00"]]);
  } finally { m.desligar(); }
});

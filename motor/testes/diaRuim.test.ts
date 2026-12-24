// "Cancela tudo de hoje", com a lista de verdade em pasta temporária e um plano inventado.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { chave, maisDias } from "../../frontend/src/motor/tarefas.ts";
import { Aprovacoes, type Pedido, type Resposta } from "../aprovacoes.ts";
import { levarODia } from "../diaRuim.ts";
import { Roteiros } from "../roteiro.ts";

const pasta = `${mkdtempSync(`${tmpdir()}/dia-ruim-`)}/`;
process.env.CORTANA_TAREFAS = `${pasta}tarefas.json`; // nunca a lista de verdade
const HOJE = chave(new Date()), AMANHA = maisDias(HOJE, 1), ONTEM = maisDias(HOJE, -1);
const t = (numero: number, descricao: string, prazo: string | null, mais = {}) => ({ numero, descricao, prazo, concluida: false, ...mais });
const TAREFAS = [
  t(1, "Relatório", HOJE, { lembrete: `${HOJE}T00:00` }), t(2, "Ligar", null, { lembrete: `${HOJE}T23:59` }), t(3, "Inglês", HOJE, { repete: { dias: [0, 1, 2, 3, 4, 5, 6], desde: ONTEM }, lembrete: `${HOJE}T23:59` }),
  t(4, "Prova", maisDias(HOJE, 5)), t(5, "Atrasada", ONTEM), t(6, "Avisar um dia antes", HOJE, { lembrete: `${ONTEM}T18:30`, avisado: `${ONTEM}T18:30` }),
];
const bloco = (id: string, titulo: string, mais = {}) => ({ id, de: "00:00", ate: "23:59", titulo, ...mais });
const PLANO = { aprovado: { em: 1, fora: [], blocos: [bloco("a", "Relatório", { tarefa: 1 }), bloco("b", "Soldar a placa", { projeto: 9 }), bloco("c", "Ler", { feito: true })] } };
const lista = () => Object.fromEntries((JSON.parse(readFileSync(`${pasta}tarefas.json`, "utf-8")).tarefas as any[]).map((x) => [x.numero, x]));

async function cancelar(resposta: Resposta, marcados?: number[], { tarefas = TAREFAS as unknown[], plano = PLANO as object, eventos = [{ de: new Date(`${HOJE}T23:00`), ate: new Date(`${AMANHA}T00:00`), diaTodo: false, livre: false, titulo: "Jantar" }] as unknown[] | null } = {}) {
  writeFileSync(`${pasta}tarefas.json`, JSON.stringify({ proximo: 9, tarefas }));
  writeFileSync(`${pasta}roteiro.json`, JSON.stringify({ [HOJE]: plano }));
  const dia = { eventos: () => eventos ?? undefined, conferir: async () => {} } as never, roteiros = new Roteiros(pasta, dia), pedidos: Pedido[] = [], saiu: string[] = [];
  const aprovacoes: Aprovacoes = new Aprovacoes(() => { for (const p of aprovacoes.lista()) queueMicrotask(() => { if (aprovacoes.encerrar(p.id, resposta, marcados)) pedidos.push(p); }); });
  const texto = await levarODia({ dia, roteiros, plano: { acompanhar() {} }, aprovacoes, aoSoltar: (id) => void saiu.push(id) });
  return { texto, roteiros, pedidos, saiu };
}

test("dia ruim: um pedido só, com tudo o que falta hoje", async () => {
  const { texto, roteiros, pedidos, saiu } = await cancelar("aprovado");
  assert.deepEqual(pedidos.map((p) => p.itens), [["Relatório: vai para amanhã, com aviso às 00:00", "Ligar: vai para amanhã, com aviso às 23:59", "Avisar um dia antes: vai para amanhã, com aviso às 18:30", "Inglês: sem aviso hoje", "Soldar a placa: sai do plano de hoje"]]);
  const l = lista();
  assert.deepEqual([l[1].prazo, l[1].lembrete, l[2].prazo, l[2].lembrete, l[6].prazo, l[6].lembrete], [AMANHA, `${AMANHA}T00:00`, null, `${AMANHA}T23:59`, AMANHA, `${AMANHA}T18:30`]);
  assert.deepEqual([l[3].prazo, l[3].lembrete, l[3].avisado], [HOJE, `${HOJE}T23:59`, `${HOJE}T23:59`]); // a rotina continua no dia dela, calada
  assert.deepEqual([l[4], l[5]], [TAREFAS[3], TAREFAS[4]]); // o que não é de hoje não muda
  assert.deepEqual([roteiros.aFazer(), saiu, roteiros.ver()[0].blocos.filter((b) => b.feito).map((b) => b.titulo)], [[], ["a", "b"], ["Ler"]]);
  assert.match(texto, /A rotina fica como está e volta sozinha na próxima vez: Inglês\.\nAinda na agenda de hoje, e só ele desmarca: 23:00 Jantar\.$/);
});

test("dia ruim: só o que ele deixou marcado, e nada com o Negar", async () => {
  const { roteiros } = await cancelar("aprovado", [1]);
  assert.deepEqual([lista()[1].prazo, lista()[2].lembrete, roteiros.aFazer().map((b) => b.id)], [HOJE, `${AMANHA}T23:59`, ["a", "b"]]);
  const negado = await cancelar("negado");
  assert.match(negado.texto, /^NADA FOI ALTERADO/);
  assert.deepEqual([Object.values(lista()), negado.roteiros.aFazer().length], [TAREFAS, 2]);
});

test("dia ruim: a proposta sem resposta também some; sem nada para levar, não pede nada", async () => {
  const { roteiros, pedidos } = await cancelar("aprovado", undefined, { tarefas: [], plano: { proposta: PLANO.aprovado } });
  assert.deepEqual([pedidos[0].detalhe, roteiros.ver()], ["Proposta de plano para hoje: some", []]);
  const nada = await cancelar("aprovado", undefined, { tarefas: [TAREFAS[3], TAREFAS[4]], plano: {}, eventos: null });
  assert.deepEqual([nada.pedidos, nada.texto], [[], "Não há nada de hoje para levar para amanhã.\nA agenda não foi lida: não diga que o resto do dia está livre."]);
});

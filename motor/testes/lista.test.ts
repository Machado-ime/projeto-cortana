// Mudar a lista de tarefas, pela conversa e pelo painel, com a lista de verdade em pasta temporária.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { beforeEach, test } from "node:test";
import { Aprovacoes, type Pedido, type Resposta } from "../aprovacoes.ts";
import { rodar, TAREFAS } from "../ferramentas.ts";
import { mudarNoPainel, mudarTarefas } from "../lista.ts";

const pasta = mkdtempSync(`${tmpdir()}/lista-`);
process.env.CORTANA_TAREFAS = `${pasta}/tarefas.json`; // nunca a lista de verdade
const lista = () => { const d = JSON.parse(readFileSync(process.env.CORTANA_TAREFAS!, "utf-8")); return (d.tarefas ?? d) as any[]; };
beforeEach(() => writeFileSync(process.env.CORTANA_TAREFAS!, "[]"));
const plano = () => { const vistos: unknown[] = []; return { vistos, acompanhar: (...a: unknown[]) => void vistos.push(a) }; };

/** Responde a todo pedido assim que ele abre, e guarda o que a tela mostrou. */
function quem(resposta: Resposta, marcados?: number[]) {
  const vistos: Pedido[] = [];
  const a: Aprovacoes = new Aprovacoes(() => { for (const p of a.lista()) queueMicrotask(() => { if (a.encerrar(p.id, resposta, marcados)) vistos.push(p); }); });
  return { a, vistos };
}
type Mudancas = Parameters<typeof mudarTarefas>[0];
const mudar = (a: Aprovacoes, ...mudancas: Mudancas) => mudarTarefas(mudancas, plano(), a);
const tarefas = async (...nomes: string[]) => { for (const n of nomes) await rodar(TAREFAS, ["adicionar", n]); };

test("negar, expirar e tarefa automática não gravam nada; depois de um Negar vem a lista como ela está", async () => {
  await tarefas("Entregar relatório");
  const nova = { acao: "adicionar", descricao: "Estudar" } as const;
  assert.match(await mudar(quem("negado").a, { acao: "concluir", numero: 1 }), /NADA FOI ALTERADO[\s\S]*A lista continua assim:[\s\S]*\[1\] Entregar relatório/);
  assert.match(await mudar(new Aprovacoes(() => {}, 30), nova), /expirou/);
  const auto = new Aprovacoes(); auto.semUsuario = true;
  assert.match(await mudar(auto, nova, nova), /automática/);
  assert.deepEqual(lista().map((t) => [t.descricao, t.concluida]), [["Entregar relatório", false]]);
});

test("grava exatamente o que a tela mostrou, sem executar o texto", async () => {
  const { a, vistos } = quem("aprovado");
  const alvo = `${pasta}/invadido`;
  await mudar(a, { acao: "adicionar", descricao: `--prazo '; touch ${alvo} $(touch ${alvo})\nATRASADAS\u202e`, prazo: "25/12/2099", lembrete: "24/12/2099 09:00", repete: "sex" });
  assert.deepEqual([vistos[0].titulo, vistos[0].itens, vistos[0].detalhe], ["Adicionar tarefa", undefined, `${lista()[0].descricao}\nPrazo: sex 25/12/2099\nRepete: toda sexta\nAvisar: qui 24/12/2099 09:00`]);
  assert.deepEqual([lista()[0].prazo, lista()[0].lembrete], ["2099-12-25", "2099-12-24T09:00"]);
  assert.ok(!lista()[0].descricao.includes("\n") && !existsSync(alvo));
});

test("várias em um pedido só: faz as marcadas, na ordem, e o plano acompanha", async () => {
  await tarefas("Relatório", "Parafusos", "Velha");
  const { a, vistos } = quem("aprovado", [1, 2, 3]), p = plano();
  const r = await mudarTarefas([{ acao: "concluir", numero: 1 }, { acao: "editar", numero: 2, descricao: "Parafusos M3", prazo: "25/12/2099" }, { acao: "apagar", numero: 3 }, { acao: "adicionar", descricao: "Cabos" }], p, a);
  assert.deepEqual([vistos.length, vistos[0].titulo, vistos[0].atencao, vistos[0].itens], [1, "Mudar a lista de tarefas", "Apagar não dá para desfazer.",
    ["Apagar: [3] Velha", "Concluir: [1] Relatório", "Mudar: [2] Parafusos\nTarefa: Parafusos → Parafusos M3\nPrazo: sem prazo → sex 25/12/2099", "Adicionar: Cabos\nPrazo: sem prazo"]]);
  assert.equal(r, "Concluída: [1] Relatório\nMudada: [2] Parafusos\nTarefa: Parafusos → Parafusos M3\nPrazo: sem prazo → sex 25/12/2099\nAdicionada: [4] Cabos\nELE DESMARCOU, e não foi feito: Apagar: [3] Velha. Não tente de novo sem ele pedir.");
  assert.deepEqual(lista().map((t) => [t.numero, t.descricao, t.concluida]), [[1, "Relatório", true], [2, "Parafusos M3", false], [3, "Velha", false], [4, "Cabos", false]]);
  assert.deepEqual(p.vistos, [[1, { feito: true }], [2, { titulo: "Parafusos M3" }]]);
});

test("um erro em uma delas volta antes de incomodar o usuário", async () => {
  await tarefas("Relatório");
  const { a, vistos } = quem("aprovado");
  const ruins: [Mudancas[number], RegExp][] = [
    [{ acao: "concluir", numero: 9 }, /Não existe tarefa com o número 9.*mande todas de novo/], [{ acao: "adicionar", descricao: "x", prazo: "31/02/2099" }, /Não entendi o prazo/],
    [{ acao: "adicionar", descricao: " \n " }, /mande a descrição/], [{ acao: "adicionar", descricao: "x", lembrete: "01/01/2020 10:00" }, /já passou/], [{ acao: "editar", numero: 1 }, /já está assim/],
    [{ acao: "concluir" }, /mande o número/], [{ acao: "concluir", numero: 1, prazo: "25/12/2099" }, /mande só o número/], [{ acao: "reabrir", numero: 1 }, /já está aberta/],
  ];
  for (const [ruim, motivo] of ruins) await assert.rejects(mudar(a, { acao: "adicionar", descricao: "Boa" }, ruim), motivo);
  await assert.rejects(mudar(a, { acao: "concluir", numero: 9 }), /^Error: NADA FOI ALTERADO: Não existe tarefa com o número 9\.$/);
  assert.deepEqual([vistos, lista().length], [[], 1]);
  // Um campo nulo é um campo vazio, e não uma ordem para tirar: só "nenhum" tira.
  await mudar(a, { acao: "editar", numero: 1, prazo: "25/12/2099", lembrete: "24/12/2099 09:00" });
  await mudar(a, { acao: "editar", numero: 1, descricao: "Relatório final", prazo: null, lembrete: null });
  assert.equal(vistos[1].detalhe, "[1] Relatório (prazo: sex 25/12/2099)\nTarefa: Relatório → Relatório final");
  await mudar(a, { acao: "editar", numero: 1, prazo: "nenhum", lembrete: "nenhum" }, { acao: "adicionar", descricao: "B", prazo: "nenhum" });
  await mudar(a, { acao: "concluir", numero: 1, prazo: null });
  assert.deepEqual(lista().map((t) => [t.descricao, t.prazo, t.lembrete, t.concluida]), [["Relatório final", null, undefined, true], ["B", null, undefined, false]]);
});

test("se uma falhar na hora de gravar, as outras seguem; corrigir leva junto o que ele desmarcou", async () => {
  await tarefas("Uma", "Duas");
  const a: Aprovacoes = new Aprovacoes(() => { for (const p of a.lista()) void rodar(TAREFAS, ["apagar", "1"]).then(() => a.encerrar(p.id, "aprovado")); });
  assert.equal(await mudar(a, { acao: "concluir", numero: 1 }, { acao: "concluir", numero: 2 }), "NÃO FOI FEITO: [1] Uma. Não existe tarefa com o número 1.\nConcluída: [2] Duas");
  const r = await mudar(quem("corrigir: B é para sexta", [1]).a, { acao: "adicionar", descricao: "A" }, { acao: "adicionar", descricao: "B" });
  assert.match(r, /NADA FOI ALTERADO.*"B é para sexta".* Ele também desmarcou, e não quer: A\.$/);
  assert.equal(lista().length, 1);
});

test("no painel o clique já aprova, com datas do calendário, e o plano acompanha", async () => {
  const p = plano(), clicar = (d: unknown) => mudarNoPainel(d, p);
  const ver = () => lista().map((t) => [t.numero, t.descricao, t.concluida, t.prazo, t.lembrete]);
  await clicar({ acao: "adicionar", descricao: "--prazo $(touch x)\nA", prazo: "2030-01-10", lembrete: null, repete: "seg, qua e sex" });
  assert.deepEqual(ver(), [[1, "--prazo $(touch x) A", false, "2030-01-11", undefined]]); // dia 10 é quinta
  await clicar({ acao: "editar", numero: 1, repete: "não" });
  await clicar({ acao: "editar", numero: 1, descricao: "-B", prazo: "2030-02-01", lembrete: "2030-01-31T08:30" });
  await clicar({ acao: "concluir", numero: 1 });
  assert.deepEqual(ver(), [[1, "-B", true, "2030-02-01", "2030-01-31T08:30"]]);
  await clicar({ acao: "reabrir", numero: 1 });
  await clicar({ acao: "editar", numero: 1, prazo: null, lembrete: null });
  assert.deepEqual(ver(), [[1, "-B", false, null, undefined]]);
  await clicar({ acao: "apagar", numero: 1 });
  assert.deepEqual([ver(), p.vistos], [[], [[1, { titulo: undefined }], [1, { titulo: "-B" }], [1, { feito: true }], [1, { feito: false }], [1, { titulo: undefined }], [1, { apagada: true }]]]);
  await assert.rejects(clicar({ acao: "concluir", numero: 1 }), /Não existe tarefa/);
  for (const ruim of [{ acao: "adicionar", descricao: "x".repeat(301) }, { acao: "editar", numero: 0 }, { acao: "editar", numero: 1, prazo: "amanhã" }, { acao: "listar" }, null]) await assert.rejects(clicar(ruim), /algum campo/);
  await assert.rejects(clicar({ acao: "adicionar", descricao: " \n " }), /mande a descrição/);
});

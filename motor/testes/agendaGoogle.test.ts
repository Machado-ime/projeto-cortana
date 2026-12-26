// Sem IA e sem internet: o script é de mentira, e os compromissos, inventados.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mudarAgenda } from "../agendaGoogle.ts";
import { Aprovacoes } from "../aprovacoes.ts";

const falso = () => {
  const usos: string[][] = [];
  return { usos, rodar: async (_: string, a: string[] = []) => {
    usos.push(a);
    const m = JSON.parse(a[1]);
    if (a[0] === "fazer") return `FEITO ${m.texto}`;
    if (m.titulo === "ruim") throw new Error("Data inválida.");
    return JSON.stringify({ texto: m.titulo ?? m.codigo, segredo: "pedido" });
  } };
};
const criar = (titulo: string) => ({ acao: "criar" as const, titulo });

test("só grava depois do sim, e exatamente o que foi conferido", async () => {
  const { usos, rodar } = falso(), ap = new Aprovacoes();
  const fim = mudarAgenda([criar("Banca"), { acao: "excluir", codigo: "abcde" }], ap, "Cuidado.", rodar);
  await new Promise((ok) => setTimeout(ok, 10));
  const [p] = ap.lista();
  assert.deepEqual([p.titulo, p.itens], ["Mudar a agenda", ["Excluir: abcde", "Criar: Banca"]]);
  assert.match(p.atencao!, /Cuidado\. Excluir tira/);
  assert.ok(usos.every((u) => u[0] === "conferir"));
  ap.encerrar(p.id, "aprovado", [1]);
  assert.match(await fim, /^FEITO Banca\nELE DESMARCOU/);
  assert.deepEqual(usos.filter((u) => u[0] === "fazer"), [["fazer", JSON.stringify({ texto: "Banca", segredo: "pedido" })]]);
});

test("negado, sem usuário ou com erro, nada é gravado", async () => {
  const { usos, rodar } = falso(), ap = new Aprovacoes();
  const fim = mudarAgenda([criar("Banca")], ap, undefined, rodar);
  await new Promise((ok) => setTimeout(ok, 10));
  assert.equal(ap.lista()[0].atencao, undefined);
  ap.encerrar(ap.lista()[0].id, "negado");
  assert.match(await fim, /NADA FOI ALTERADO/);
  await assert.rejects(mudarAgenda([criar("Banca"), criar("ruim")], ap, undefined, rodar), /NADA FOI ALTERADO: Data inválida/);
  ap.semUsuario = true;
  assert.match(await mudarAgenda([criar("Banca")], ap, undefined, rodar), /NADA FOI ALTERADO/);
  assert.ok(usos.every((u) => u[0] === "conferir"));
});

// Um OpenProject de mentira: nada aqui toca no de verdade.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { after, beforeEach, test } from "node:test";
import { Aprovacoes } from "../aprovacoes.ts";
import { OpenProject } from "../openproject.ts";

const pasta = mkdtempSync(`${tmpdir()}/openproject-`);
writeFileSync(`${pasta}/token`, "segredo\n");
let criadas: any[] = [], comandos: string[][] = [], ativo = "active", pronto = true;
const servidor = createServer(async (req, res) => {
  const fim = (codigo: number, d: unknown) => res.writeHead(codigo, { "content-type": "application/json" }).end(JSON.stringify(d));
  if (req.url === "/health_checks/default") return fim(pronto ? 200 : 502, {});
  if (req.headers.authorization !== `Basic ${Buffer.from("apikey:segredo").toString("base64")}`) return fim(401, { message: "sem acesso" });
  let corpo = "";
  for await (const p of req) corpo += p;
  if (req.method === "POST") { criadas.push(JSON.parse(corpo)); return fim(201, { id: 9, subject: JSON.parse(corpo).subject }); }
  if (req.url === "/api/v3/projects/1") return fim(200, { name: "Robô" });
  if (req.url!.startsWith("/api/v3/projects?")) return fim(200, { _embedded: { elements: [{ id: 1, name: "Robô", active: true }, { id: 2, name: "Velho", active: false }] } });
  if (req.url!.includes("work_packages?")) return fim(200, { total: 2, _embedded: { elements: [{ id: 3, subject: "Montar\nbase", dueDate: "2027-01-04", _links: { type: { title: "Tarefa" }, status: { title: "Novo" }, project: { title: "Robô" } } }] } });
  fim(404, { message: "não achei" });
});
await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
after(() => { servidor.closeAllConnections(); servidor.close(); });
beforeEach(() => { criadas = []; comandos = []; ativo = "active"; pronto = true; });

const novo = (arquivo = `${pasta}/token`) => new OpenProject({
  endereco: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`, arquivo,
  controlar: async (...a) => { comandos.push(a); return { certo: true, texto: a[0] === "is-active" ? ativo : "" }; },
});
function quem(resposta: "aprovado" | "negado") {
  const vistos: string[] = [];
  const a: Aprovacoes = new Aprovacoes(() => { for (const p of a.lista()) queueMicrotask(() => { if (a.encerrar(p.id, resposta)) vistos.push(p.detalhe); }); });
  return { a, vistos };
}

test("situação: ausente, desligado, ligando e ligado", async () => {
  assert.equal(await novo(`${pasta}/nada`).situacao(), "ausente");
  assert.equal(await novo().situacao(), "ligado");
  pronto = false;
  assert.equal(await novo().situacao(), "ligando");
  await assert.rejects(novo().projetos(), /ainda está ligando/);
  ativo = "inactive";
  assert.equal(await novo().situacao(), "desligado");
  await assert.rejects(novo().projetos(), /desligado/);
  await assert.rejects(novo(`${pasta}/nada`).mudar("ligar"), /não está instalado/);
  comandos = [];
  await novo().mudar("ligar"); await novo().mudar("desligar");
  assert.deepEqual(comandos, [["start", "openproject"], ["stop", "openproject"]]);
});

test("lê projetos ativos e tarefas, uma por linha", async () => {
  assert.equal(await novo().projetos(), "[1] Robô");
  assert.equal(await novo().tarefas(), "#3 Montar base (Tarefa, Novo, prazo 04/01/2027, projeto Robô)\nMostrando 1 de 2. O resto está em " + `http://127.0.0.1:${(servidor.address() as AddressInfo).port}.`);
  await assert.rejects(novo().tarefas(7).then(() => novo().criar(quem("aprovado").a, { projeto: 7, titulo: "x" })), /não achei/);
});

test("criar: só com aprovação, e grava o que a tela mostrou", async () => {
  assert.match(await novo().criar(quem("negado").a, { projeto: 1, titulo: "Soldar" }), /NADA FOI ALTERADO/);
  const auto = new Aprovacoes(); auto.semUsuario = true;
  assert.match(await novo().criar(auto, { projeto: 1, titulo: "Soldar" }), /automática/);
  assert.equal(criadas.length, 0);
  const { a, vistos } = quem("aprovado");
  assert.match(await novo().criar(a, { projeto: 1, titulo: "Soldar\nplaca", descricao: "com\u202e cuidado", inicio: "01/01/2027", prazo: "04/01/2027" }), /#9 Soldar placa/);
  assert.equal(vistos[0], "Soldar placa\nProjeto: Robô\nInício: sex 01/01/2027\nPrazo: seg 04/01/2027\nDescrição: com cuidado");
  assert.deepEqual(criadas, [{ subject: "Soldar placa", description: { raw: "com cuidado" }, startDate: "2027-01-01", dueDate: "2027-01-04" }]);
  await assert.rejects(novo().criar(a, { projeto: 1, titulo: "x", prazo: "31/02/2027" }), /não é uma data/);
  await assert.rejects(novo().criar(a, { projeto: 1, titulo: "x", inicio: "05/01/2027", prazo: "04/01/2027" }), /depois do prazo/);
});

// Um OpenProject de mentira: nada aqui toca no de verdade.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { after, beforeEach, test } from "node:test";
import { Aprovacoes } from "../aprovacoes.ts";
import { ferramentasDoOpenProject, OpenProject, type Situacao } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";

const pasta = mkdtempSync(`${tmpdir()}/openproject-`);
writeFileSync(`${pasta}/token`, "segredo\n");
let criadas: any[] = [], filhas: any[] = [], versao = 5, comandos: string[][] = [], ativo = "active", pronto = true, registro = "";
const servidor = createServer(async (req, res) => {
  const fim = (codigo: number, d: unknown) => res.writeHead(codigo, { "content-type": "application/json" }).end(JSON.stringify(d));
  if (req.url === "/health_checks/default") return fim(pronto ? 200 : 502, {});
  if (req.headers.authorization !== `Basic ${Buffer.from("apikey:segredo").toString("base64")}`) return fim(401, { message: "sem acesso" });
  let corpo = "";
  for await (const p of req) corpo += p;
  const d = corpo && JSON.parse(corpo);
  const opcoes = (...nomes: string[]) => ({ _embedded: { allowedValues: nomes.map((name, i) => ({ name, _links: { self: { href: `/${name}/${i + 1}` } } })) } });
  if (req.url!.endsWith("/form")) {
    const titulo = (link: any) => ({ title: link?.href.split("/")[1] });
    return fim(200, { _embedded: {
      validationErrors: d.percentageDone === 100 ? { p: { message: "Progresso inválido." } } : {},
      schema: { status: opcoes("Novo", "Em execução"), type: opcoes("Tarefa"), priority: opcoes("Alta") },
      payload: { subject: d.subject, startDate: d.startDate ?? null, dueDate: d.dueDate ?? null, description: d.description, _links: { status: titulo(d._links?.status ?? { href: "/Novo/1" }) } },
    } });
  }
  if (req.method === "PATCH") {
    if (d.lockVersion !== versao) return fim(409, { message: "conflito" });
    criadas.push(d); return fim(200, {});
  }
  if (req.url === "/api/v3/work_packages/3") return fim(200, { id: 3, subject: "Montar", lockVersion: 5 });
  if (req.method === "POST") { criadas.push(d); return fim(201, { id: 9, subject: d.subject, name: d.name }); }
  if (req.url === "/api/v3/projects/1") return fim(200, { name: "Robô" });
  if (req.url!.startsWith("/api/v3/projects?")) return fim(200, { _embedded: { elements: [{ id: 1, name: "Robô", active: true }, { id: 2, name: "Velho", active: false }] } });
  if (req.url!.includes("work_packages?")) return fim(200, { total: 2, _embedded: { elements: [{ id: 3, subject: "Montar\nbase", dueDate: "2027-01-04", _links: { type: { title: "Tarefa" }, status: { title: "Novo" }, project: { title: "Robô" } } }, ...filhas] } });
  fim(404, { message: "não achei" });
});
await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
after(() => { servidor.closeAllConnections(); servidor.close(); });
beforeEach(() => { versao = 5; criadas = []; filhas = []; comandos = []; ativo = "active"; pronto = true; registro = ""; });

const novo = (arquivo = `${pasta}/token`) => new OpenProject({
  endereco: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`, arquivo,
  controlar: async (...a) => { comandos.push(a); return { certo: true, texto: a[0] === "is-active" ? ativo : "" }; }, registro: async () => registro,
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

// Como o OpenProject escreve cada pedido no registro dele.
const linha = (caminho: string, metodo = "GET") => `I, [2026-12-24T12:00:00.000001 #1]  INFO -- : [a1] method=${metodo} path=${caminho} duration=9.1 status=200 user=4`;
const DORMINDO = [...Array(118).fill(linha("/health_checks/default")), linha("/api/v3/work_packages"), linha("/api/v3/notifications"), linha("/api/v3/queries"),
  linha("/work_packages/3/activities/update_streams"), linha("/projects/robo/meetings/2/check_for_updates"), "checkpoint starting: time"];

test("sem uso: só as consultas que acontecem sozinhas, por uma hora", async () => {
  const parado = (linhas: string[], op = novo()) => { registro = linhas.join("\n"); return op.parado(); };
  assert.equal(await parado(DORMINDO), true);
  for (const uso of [linha("/projects/robo"), linha("/api/v3/work_packages/3"), linha("/api/v3/work_packages", "POST"), linha("/api/v3/queries/form", "POST"), linha("/api/v3/projects")]) assert.equal(await parado([...DORMINDO, uso]), false, uso);
  assert.equal(await parado([]), false); // sem registro, não dá para saber
  assert.equal(await parado(DORMINDO.slice(30)), false); // o computador dormiu parte da hora
  assert.equal(await parado([...DORMINDO, "Started openproject.service - OpenProject em http://localhost:5200."]), false); // ligado agora há pouco
  // Listar pela conversa também conta. No registro é igual à cópia automática, então quem lembra é ele.
  const op = novo();
  await op.tarefas();
  assert.equal(await parado(DORMINDO, op), false);
  assert.equal(await op.parado(Date.now() + 61 * 60_000), true);
});

test("o motor desliga sem uso, conta na tela e copia os projetos quando a conversa os muda", async () => {
  let situacao: Situacao = "ligado", parado = false, copias = 0, certo = true;
  const op = { situacao: async () => situacao, parado: async () => parado, mudouEm: 0, abertas: async () => { copias++; return []; },
    mudar: async (acao: string) => { if (!certo) throw new Error("Não consegui."); situacao = acao === "ligar" ? "ligado" : "desligado"; } };
  const m = criarMotor({ portas: [], dados: `${pasta}/dados/`, transcricao: { transcrever: async () => "" }, openproject: op as never });
  const ver = () => { const e = m.estado(); return [e.openproject, !!e.openprojectSemUso]; };
  await m.conferirProjetos(); await m.conferirProjetos();
  assert.deepEqual([ver(), copias], [["ligado", false], 1]);
  op.mudouEm = Date.now() + 1;
  await m.conferirProjetos();
  assert.equal(copias, 2);
  parado = true; certo = false;
  await m.conferirProjetos();
  assert.deepEqual(ver(), ["ligado", false]); // não desligou: não diz que desligou
  certo = true;
  await m.conferirProjetos();
  assert.deepEqual(ver(), ["desligado", true]);
  situacao = "ligado"; parado = false;
  await m.conferirProjetos();
  assert.deepEqual(ver(), ["ligado", false]);
});

test("lê projetos ativos e tarefas, uma por linha", async () => {
  assert.equal(await novo().projetos(), "[1] Robô");
  assert.equal(await novo().tarefas(), "#3 Montar base (Tarefa, Novo, prazo seg 04/01/2027, projeto Robô)\nMostrando 1 de 2. O resto está em " + `http://127.0.0.1:${(servidor.address() as AddressInfo).port}.`);
  await assert.rejects(novo().tarefas({ projeto: 7 }).then(() => novo().criar(quem("aprovado").a, { projeto: 7, tarefas: [{ titulo: "x" }] })), /não achei/);
});

test("as abertas em partes, para a tela: a que tem outras dentro vem marcada", async () => {
  const [a] = await novo().abertas();
  assert.deepEqual(a, { numero: 3, titulo: "Montar base", projeto: "Robô", tipo: "Tarefa", estado: "Novo", inicio: null, prazo: "2027-01-04", progresso: 0 });
  filhas = [{ id: 4, subject: "Soldar", percentageDone: 30, _links: { parent: { href: "/api/v3/work_packages/3" }, assignee: { title: "Ana" }, project: { title: "Robô" } } }];
  assert.deepEqual((await novo().abertas()).map((p) => [p.numero, p.contem, p.progresso, p.com]), [[3, true, 0, undefined], [4, undefined, 30, "Ana"]]);
});

test("criar: só com aprovação, e grava o que a tela mostrou", async () => {
  const criar = (a: Aprovacoes, ...tarefas: Parameters<OpenProject["criar"]>[1]["tarefas"]) => novo().criar(a, { projeto: 1, tarefas });
  assert.match(await criar(quem("negado").a, { titulo: "Soldar" }), /NADA FOI ALTERADO/);
  const auto = new Aprovacoes(); auto.semUsuario = true;
  assert.match(await criar(auto, { titulo: "Soldar" }), /automática/);
  assert.equal(criadas.length, 0);
  const { a, vistos } = quem("aprovado");
  assert.match(await criar(a, { titulo: "Soldar\nplaca", descricao: "com\u202e cuidado", inicio: "01/01/2027", prazo: "04/01/2027" }), /#9 Soldar placa/);
  assert.equal(vistos[0], "Soldar placa\nProjeto: Robô\nPrazo: seg 04/01/2027\nEstado: Novo\nInício: sex 01/01/2027\nDescrição: com cuidado");
  assert.deepEqual(criadas, [{ subject: "Soldar placa", description: { raw: "com cuidado" }, startDate: "2027-01-01", dueDate: "2027-01-04", _links: {} }]);
  await assert.rejects(criar(a, { titulo: "x", prazo: "31/02/2027" }), /^Error: O prazo .* não é uma data/);
  await assert.rejects(criar(a, { titulo: "x", inicio: "05/01/2027", prazo: "04/01/2027" }), /depois do prazo/);
  await assert.rejects(criar(a, { titulo: "Boa" }, { titulo: "Ruim", prazo: "31/02/2027" }), /Ruim: .*não é uma data.*mande todas de novo/);
  assert.equal(criadas.length, 1);
});

test("desligado, a última cópia responde na hora e diz de quando é; ligado, vale o que está lá", async () => {
  const passo = (numero: number, titulo: string, projeto: string) => ({ numero, titulo, projeto, tipo: "Tarefa", estado: "Novo", inicio: null, prazo: null, progresso: 0 });
  const copia = { em: new Date(2027, 0, 4, 11, 35).getTime(), tarefas: [passo(3, "Montar", "Robô"), passo(8, "Escrever", "Artigo")] };
  const ler = async (nome: string, dados = {}, c: typeof copia | undefined = copia) => {
    const achada = ferramentasDoOpenProject(novo(), quem("negado").a, () => {}, () => c)(async (f) => ({ content: [{ type: "text", text: await Promise.resolve().then(f).catch((e: Error) => e.message) }] })).find((t) => t.name === nome)!;
    return (await achada.handler(dados as never, {}) as any).content[0].text as string;
  };
  assert.equal(await ler("listar_projetos"), "[1] Robô");
  ativo = "inactive";
  assert.match(await ler("listar_projetos"), /^O OpenProject está desligado\. .*04\/01\/2027, 11:35.*\n#3 Montar \(.*projeto Robô\)\n#8 Escrever \(.*projeto Artigo\)$/);
  assert.match(await ler("listar_tarefas_do_projeto", { busca: "robo" }), /\n#3 Montar[^\n]*$/);
  assert.match(await ler("listar_tarefas_do_projeto", { busca: "drone" }), /Nenhuma tarefa aberta com esse texto na cópia\.$/);
  assert.equal(await ler("listar_projetos", {}, null as never), "O OpenProject está desligado. Dá para ligar em Projetos, no HUD, ou com ligar_openproject.");
});

test("criar várias: um pedido só, e as desmarcadas ficam de fora", async () => {
  const a: Aprovacoes = new Aprovacoes(() => { for (const p of a.lista()) { pedido = p; queueMicrotask(() => a.encerrar(p.id, "aprovado", [0, 2])); } });
  let pedido: ReturnType<Aprovacoes["lista"]>[number] | undefined;
  const r = await novo().criar(a, { projeto: 1, tarefas: [{ titulo: "Soldar", prazo: "04/01/2027" }, { titulo: "Pintar" }, { titulo: "Testar" }] });
  assert.deepEqual([pedido!.titulo, pedido!.itens], ["Criar 3 tarefas no projeto Robô", ["Soldar\nPrazo: seg 04/01/2027 · Estado: Novo", "Pintar\nPrazo: sem prazo · Estado: Novo", "Testar\nPrazo: sem prazo · Estado: Novo"]]);
  assert.deepEqual(criadas.map((c) => c.subject), ["Soldar", "Testar"]);
  assert.match(r, /#9 Soldar.*\n.*#9 Testar.*\nELE DESMARCOU, e não foi feito: Pintar\./);
});

test("mudar: a tela mostra antes e depois, e nada é gravado sem o sim, com erro ou se a tarefa mudou", async () => {
  assert.match(await novo().mudarTarefas(quem("negado").a, [{ numero: 3, estado: "em execucao" }]), /NADA FOI ALTERADO/);
  const { a, vistos } = quem("aprovado");
  const mudar = (...m: Parameters<OpenProject["mudarTarefas"]>[1]) => novo().mudarTarefas(a, m);
  await assert.rejects(mudar({ numero: 3, estado: "Feito" }), /Opções: Novo, Em execução/);
  await assert.rejects(mudar({ numero: 3, progresso: 100 }), /Progresso inválido/);
  assert.match(await mudar({ numero: 3, estado: "novo" }), /já está assim: #3 Montar/);
  assert.deepEqual([vistos, criadas], [[], []]);
  await mudar({ numero: 3, estado: "em execucao", prazo: "04/01/2027" });
  assert.equal(vistos[0], "#3 Montar\nEstado: Novo → Em execução\nPrazo: vazio → seg 04/01/2027");
  assert.deepEqual(criadas, [{ subject: "Montar", lockVersion: 5, dueDate: "2027-01-04", _links: { status: { href: "/Em execução/2" } } }]);
  assert.match(await mudar({ numero: 3, estado: "novo" }, { numero: 3, titulo: "Outro" }), /^Mudada no OpenProject: #3 Montar\..*\nNada a mudar, já está assim: #3 Montar\.$/);
  versao = 6;
  await assert.rejects(mudar({ numero: 3, titulo: "Outro" }), /mudou no OpenProject/);
  assert.match(await mudar({ numero: 3, titulo: "Outro" }, { numero: 3, titulo: "Mais um" }), /^NÃO FOI FEITO: #3 Montar\. .*mudou.*\nNÃO FOI FEITO/);
});

test("comentar, relacionar, registrar horas e criar projeto esperam o Aprovar", async () => {
  const acoes = (a: Aprovacoes) => [
    novo().comentar(a, { numero: 3, texto: "oi" }), novo().relacionar(a, [{ numero: 3, relacao: "bloqueia", outra: 3 }]),
    novo().registrarHoras(a, { numero: 3, minutos: 90, dia: "04/01/2027" }), novo().criarProjeto(a, { nome: "Drone" }),
  ];
  for (const r of await Promise.all(acoes(quem("negado").a))) assert.match(r, /NADA FOI ALTERADO/);
  assert.equal(criadas.length, 0);
  const { a, vistos } = quem("aprovado");
  await Promise.all(acoes(a));
  assert.equal(criadas.length, 4);
  assert.ok(vistos.includes("#3 Montar bloqueia #3 Montar"));
  assert.ok(vistos.includes("#3 Montar\nTempo: 1h30\nDia: seg 04/01/2027") && criadas.some((c) => c.hours === "PT1H30M"));
});

// A tela da Nutrição dentro da Cortana, com uma Nutrição de mentira.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, request, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { OpenProject } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";

const pasta = mkdtempSync(`${tmpdir()}/nutricao-`), site = `${pasta}/dist/`, CHAVE = "chave-do-navegador";
mkdirSync(site); writeFileSync(`${site}index.html`, "<p>HUD"); writeFileSync(`${pasta}/navegador.token`, `${CHAVE}\n`); writeFileSync(`${pasta}/cortana.token`, "outra");
type Chegou = { metodo: string; rota: string; cab: IncomingHttpHeaders; corpo: string };
const chegaram: Chegou[] = [];
const falsa = createServer(async (req, res) => {
  let corpo = "";
  for await (const p of req) corpo += p;
  chegaram.push({ metodo: req.method!, rota: req.url!, cab: req.headers, corpo });
  if (req.headers["if-none-match"] === '"v1"') return void res.writeHead(304, { etag: '"v1"' }).end();
  if (req.url === "/api/exportar") return void res.writeHead(200, { "content-type": "application/zip", "content-disposition": 'attachment; filename="tudo.zip"' }).end(Buffer.from([80, 75, 0, 255]));
  if (req.url === "/api/ruim") return void res.writeHead(422, { "content-type": "application/json" }).end('{"erro":"Informe a quantidade."}');
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", etag: '"v1"', "cache-control": "no-cache", "set-cookie": `meal_planner=${CHAVE}; HttpOnly`, "content-security-policy": "frame-ancestors 'none'" }).end("<p>Nutrição");
});
await new Promise<void>((ok) => falsa.listen(0, "127.0.0.1", ok));
Object.assign(process.env, { CORTANA_AGENDA: "/nao-existe", CORTANA_GMAIL: "/nao-existe", MEAL_PLANNER_SEGREDOS: pasta, MEAL_PLANNER_PORTA: String((falsa.address() as AddressInfo).port) });

const [AQUI, FORA] = [5196, 5188], CASA = "casa.exemplo.ts.net", DONO = "dono@exemplo.com";
const m = criarMotor({ portas: [AQUI], dados: `${pasta}/dados/`, motor: (() => { throw new Error("não deveria chamar o Claude"); }) as never, site,
  transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }), remoto: { endereco: CASA, usuario: DONO, porta: FORA } });
await m.ligar();
after(() => { m.desligar(); falsa.close(); });

type Resposta = { codigo: number; cab: IncomingHttpHeaders; corpo: Buffer };
/** `cab` com undefined tira o cabeçalho. Fora do GET, a origem é a da própria tela. */
function pedir(metodo: string, caminho: string, { porta = AQUI, corpo, ...cab }: { porta?: number; corpo?: string } & Record<string, unknown> = {}): Promise<Resposta> {
  const fora = porta === FORA, host = fora ? CASA : `localhost:${porta}`;
  const headers = Object.fromEntries(Object.entries({ host, ...(fora && { "tailscale-user-login": DONO }), ...(metodo !== "GET" && { origin: `${fora ? "https" : "http"}://${host}` }), ...(corpo && { "content-type": "application/json" }), ...cab }).filter(([, v]) => v !== undefined)) as Record<string, string>;
  return new Promise((ok, falha) => {
    request({ host: "127.0.0.1", port: porta, path: caminho, method: metodo, headers }, (res) => { const partes: Buffer[] = []; res.on("data", (p) => partes.push(p)).on("end", () => ok({ codigo: res.statusCode!, cab: res.headers, corpo: Buffer.concat(partes) })).on("error", falha); }).on("error", falha).end(corpo);
  });
}
const ultima = () => chegaram.at(-1)!;

test("a página abre no endereço da Cortana, só dentro dela, e a chave não sai deste computador", async () => {
  const r = await pedir("GET", "/nutricao/", { cookie: "meal_planner=inventada; outra=1" });
  assert.deepEqual([r.codigo, r.corpo.toString(), r.cab["set-cookie"], ultima().rota], [200, "<p>Nutrição", undefined, "/"]);
  assert.equal(ultima().cab.cookie, `meal_planner=${CHAVE}`); // a que veio do navegador é ignorada
  assert.match(String(r.cab["content-security-policy"]), /^default-src 'none'.*frame-ancestors 'self'$/);
  assert.ok(!JSON.stringify(r.cab).includes(CHAVE));
  assert.match(String((await pedir("GET", "/")).cab["content-security-policy"]), /frame-src 'self'.*frame-ancestors 'none'/);
  const semBarra = await pedir("GET", "/nutricao");
  assert.deepEqual([semBarra.codigo, semBarra.cab.location], [308, "/nutricao/"]);
  assert.equal((await pedir("GET", "/nutricao/app.js", { "if-none-match": '"v1"' })).codigo, 304);
});

test("cada pedido chega como saiu, e a resposta volta inteira, também quando é uma recusa", async () => {
  for (const [metodo, corpo] of [["POST", '{"texto":"2 ovos e 1 pão"}'], ["PUT", '{"basico":true}'], ["PATCH", '{"quantidade":2}'], ["DELETE", undefined]] as const) {
    assert.equal((await pedir(metodo, "/nutricao/api/alimentos/taco%3A12?nome=x%20y", { corpo })).codigo, 200, metodo);
    assert.deepEqual([ultima().metodo, ultima().rota, ultima().corpo, ultima().cab.origin], [metodo, "/api/alimentos/taco%3A12?nome=x%20y", corpo ?? "", undefined]);
  }
  const zip = await pedir("GET", "/nutricao/api/exportar");
  assert.deepEqual([[...zip.corpo], zip.cab["content-disposition"]], [[80, 75, 0, 255], 'attachment; filename="tudo.zip"']);
  const recusa = await pedir("POST", "/nutricao/api/ruim", { corpo: "{}" });
  assert.deepEqual([recusa.codigo, recusa.corpo.toString()], [422, '{"erro":"Informe a quantidade."}']);
});

test("outro site não lê nem muda, e a rota nunca leva a outro endereço", async () => {
  const antes = chegaram.length;
  for (const cab of [{ origin: undefined }, { origin: "https://malvado.com" }, { origin: "http://localhost:5200" }, { host: "malvado.com" }]) {
    assert.equal((await pedir("DELETE", "/nutricao/api/registro/1", cab)).codigo, 403, JSON.stringify(cab));
  }
  for (const cab of [{ origin: "https://malvado.com" }, { host: "malvado.com" }]) assert.equal((await pedir("GET", "/nutricao/api/registro", cab)).codigo, 403);
  assert.equal((await pedir("OPTIONS", "/nutricao/api/registro")).codigo, 403);
  assert.equal(chegaram.length, antes);
  await pedir("GET", "/nutricao//malvado.com/x");
  assert.equal(ultima().rota, "//malvado.com/x"); // continuou na Nutrição daqui
});

test("no telefone, só com autorização", async () => {
  const antes = chegaram.length;
  for (const c of ["/nutricao", "/nutricao/", "/nutricao/app.js", "/nutricao/api/registro"]) assert.equal((await pedir("GET", c, { porta: FORA })).codigo, 401, c);
  assert.equal((await pedir("DELETE", "/nutricao/api/registro/1", { porta: FORA })).codigo, 401);
  assert.equal(chegaram.length, antes);
  m.aparelhos.novoCodigo();
  const cookie = `__Host-cortana=${m.aparelhos.entrar(m.aparelhos.ver().codigo!.codigo, "Telefone")}`;
  assert.equal((await pedir("GET", "/nutricao/", { porta: FORA, cookie })).codigo, 200);
  assert.equal((await pedir("POST", "/nutricao/api/registro", { porta: FORA, cookie, corpo: "{}" })).codigo, 200);
  assert.equal(ultima().cab.cookie, `meal_planner=${CHAVE}`); // a chave do telefone não vai para a Nutrição
  assert.equal((await pedir("POST", "/nutricao/api/registro", { porta: FORA, cookie, corpo: "{}", origin: "https://malvado.com" })).codigo, 403);
});

test("com a Nutrição desligada, a resposta diz isso", async (t) => {
  const aviso = t.mock.method(console, "warn", () => {}), porta = process.env.MEAL_PLANNER_PORTA;
  process.env.MEAL_PLANNER_PORTA = "9";
  try {
    const r = await pedir("GET", "/nutricao/api/registro");
    assert.deepEqual([r.codigo, JSON.parse(r.corpo.toString()).erro], [502, "A Nutrição está desligada ou não respondeu."]);
    assert.ok(!JSON.stringify(aviso.mock.calls).includes(CHAVE));
  } finally { process.env.MEAL_PLANNER_PORTA = porta; }
});

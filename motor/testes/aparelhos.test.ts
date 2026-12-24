// O acesso de fora, com uma rede privada e um telefone inventados.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { gunzipSync } from "node:zlib";
import { Aparelhos, lerRemoto } from "../aparelhos.ts";
import { OpenProject } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";

const pasta = mkdtempSync(`${tmpdir()}/aparelhos-`);
Object.assign(process.env, { CORTANA_AGENDA: "/nao-existe", CORTANA_GMAIL: "/nao-existe" }); // nunca os dados de verdade

test("o código vale uma vez, por 5 minutos e até 5 erros", () => {
  let agora = 1_000_000;
  const a = new Aparelhos(`${pasta}/a.json`, () => agora);
  assert.equal(a.entrar("00000000", "x"), undefined); // sem código aberto
  a.novoCodigo();
  const { codigo } = a.ver().codigo!;
  assert.match(codigo, /^\d{8}$/);
  const chave = a.entrar(`${codigo.slice(0, 4)} ${codigo.slice(4)}`, "Telefone\n")!;
  assert.ok(a.conferir(chave));
  assert.equal(a.entrar(codigo, "outro"), undefined);
  const disco = readFileSync(`${pasta}/a.json`, "utf-8");
  assert.ok(!disco.includes(chave) && !JSON.stringify(a.ver()).includes("resumo"));
  assert.equal(statSync(`${pasta}/a.json`).mode & 0o777, 0o600);

  a.novoCodigo();
  const outro = a.ver().codigo!.codigo;
  agora += 5 * 60_000;
  assert.equal(a.entrar(outro, "x"), undefined);
  a.novoCodigo();
  const certo = a.ver().codigo!.codigo, errado = certo === "11111111" ? "22222222" : "11111111";
  for (let i = 0; i < 5; i++) assert.equal(a.entrar(errado, "x"), undefined);
  assert.equal(a.entrar(certo, "x"), undefined);

  assert.ok(new Aparelhos(`${pasta}/a.json`, () => agora).conferir(chave)); // sobrevive ao reinício
  agora += 91 * 86_400_000;
  assert.equal(a.conferir(chave), undefined); // 90 dias sem uso
});

test("remoto.json errado ou ausente deixa o acesso de fora desligado", () => {
  assert.equal(lerRemoto(`${pasta}/nada.json`), undefined);
  for (const ruim of ["{", "{}", '{"endereco":"x.y/z","usuario":"a"}', '{"endereco":"casa.exemplo.ts.net"}']) {
    writeFileSync(`${pasta}/r.json`, ruim);
    assert.equal(lerRemoto(`${pasta}/r.json`), undefined, ruim);
  }
});

const site = `${pasta}/dist/`;
const PROGRAMA = `console.log("ação");`.repeat(200);
mkdirSync(`${site}assets`, { recursive: true }); writeFileSync(`${site}index.html`, "<p>HUD"); writeFileSync(`${site}assets/index-a1.js`, PROGRAMA);
const [AQUI, FORA] = [5195, 5194];
const CASA = "casa.exemplo.ts.net", DONO = "dono@exemplo.com";
const m = criarMotor({ portas: [AQUI], dados: `${pasta}/dados/`, motor: (() => { throw new Error("não deveria chamar o Claude"); }) as never, site, pulso: 40,
  transcricao: { transcrever: async () => "fala" }, openproject: new OpenProject({ arquivo: "/nao-existe" }), remoto: { endereco: CASA, usuario: DONO, porta: FORA } });
await m.ligar();
after(() => m.desligar());

type Resposta = { codigo: number; texto: string; cookie: string };
function chamar(porta: number, caminho: string, dados?: unknown, cab: Record<string, string | undefined> = {}): Promise<Resposta> {
  const fora = porta === FORA;
  const headers: Record<string, string | undefined> = { host: fora ? CASA : `localhost:${porta}`, ...(fora && { "tailscale-user-login": DONO }),
    ...(dados !== undefined && { origin: fora ? `https://${CASA}` : `http://localhost:${porta}`, "content-type": "application/json" }), ...cab };
  for (const k of Object.keys(headers)) if (headers[k] === undefined) delete headers[k];
  return new Promise((ok, falha) => {
    const r = request({ host: "127.0.0.1", port: porta, path: caminho, method: dados === undefined ? "GET" : "POST", headers: headers as Record<string, string> },
      (res) => { let t = ""; res.on("data", (p) => (t += p)).on("end", () => ok({ codigo: res.statusCode!, texto: t, cookie: String(res.headers["set-cookie"] ?? "") })).on("error", falha); });
    r.on("error", falha).end(dados === undefined ? undefined : JSON.stringify(dados));
  });
}
async function autorizar(): Promise<string> {
  assert.equal((await chamar(AQUI, "/motor/aparelhos/codigo", {})).codigo, 200);
  const { codigo } = JSON.parse((await chamar(AQUI, "/motor/aparelhos")).texto).codigo;
  const r = await chamar(FORA, "/motor/entrar", { codigo, nome: "Telefone" });
  assert.equal(r.codigo, 200);
  for (const parte of ["__Host-cortana=", "Secure", "HttpOnly", "SameSite=Strict", "Path=/"]) assert.ok(r.cookie.includes(parte), parte);
  return r.cookie.split(";")[0];
}

test("de fora, sem autorização, só a casca da tela", async () => {
  assert.equal((await chamar(FORA, "/")).texto, "<p>HUD");
  for (const c of ["/motor/eventos", "/motor/sistema", "/motor/acesso", "/motor/aparelhos", "/voz/fala?id=x&n=0"]) assert.equal((await chamar(FORA, c)).codigo, 401, c);
  for (const c of ["/motor/mensagem", "/motor/decisao", "/motor/nova", "/motor/aparelhos/codigo", "/voz/transcrever"]) assert.equal((await chamar(FORA, c, {})).codigo, 401, c);
  assert.equal((await chamar(FORA, "/motor/eventos", undefined, { cookie: "__Host-cortana=inventada" })).codigo, 401);
  assert.equal((await chamar(FORA, "/motor/entrar", { codigo: "12345678" })).codigo, 401);
});

test("de fora, só os arquivos com nome próprio vão comprimidos, e chegam inteiros", async () => {
  const baixar = (porta: number, caminho: string, aceita?: string) => new Promise<{ tipo?: string; corpo: Buffer }>((ok, falha) => {
    request({ host: "127.0.0.1", port: porta, path: caminho, headers: { host: porta === FORA ? CASA : `localhost:${porta}`, ...(porta === FORA && { "tailscale-user-login": DONO }), ...(aceita && { "accept-encoding": aceita }) } },
      (res) => { const partes: Buffer[] = []; res.on("data", (p) => partes.push(p)).on("end", () => ok({ tipo: res.headers["content-encoding"], corpo: Buffer.concat(partes) })); }).on("error", falha).end();
  });
  for (let i = 0; i < 2; i++) { // a segunda vez vem da memória
    const { tipo, corpo } = await baixar(FORA, "/assets/index-a1.js", "gzip, deflate, br");
    assert.deepEqual([tipo, gunzipSync(corpo).toString()], ["gzip", PROGRAMA]);
    assert.ok(corpo.length < PROGRAMA.length / 10);
  }
  for (const [porta, caminho, aceita] of [[FORA, "/assets/index-a1.js"], [FORA, "/", "gzip"], [AQUI, "/assets/index-a1.js", "gzip"]] as const) {
    const { tipo, corpo } = await baixar(porta, caminho, aceita);
    assert.deepEqual([tipo, corpo.toString()], [undefined, caminho === "/" ? "<p>HUD" : PROGRAMA]);
  }
});

test("de fora, recusa outro endereço, outro site, outra pessoa e a internet aberta, mesmo com a chave", async () => {
  const cookie = await autorizar();
  assert.equal((await chamar(FORA, "/motor/acesso", undefined, { cookie })).codigo, 200);
  for (const cab of [{ host: "malvado.com" }, { host: `localhost:${FORA}` }, { origin: "https://malvado.com" }, { "tailscale-user-login": "outro@exemplo.com" }, { "tailscale-user-login": undefined }]) {
    assert.equal((await chamar(FORA, "/motor/acesso", undefined, { cookie, ...cab })).codigo, 403, JSON.stringify(cab));
  }
  assert.equal((await chamar(FORA, "/motor/parar", {}, { cookie, origin: undefined })).codigo, 404);
  // A porta daqui não aceita o endereço de fora.
  assert.equal((await chamar(AQUI, "/motor/acesso", undefined, { host: CASA })).codigo, 403);
});

test("o telefone autorizado usa a Cortana, mas não mexe nos aparelhos", async () => {
  const cookie = await autorizar();
  const pedido = m.aprovacoes.pedir("Teste", "x");
  assert.equal((await chamar(FORA, "/motor/decisao", { id: m.aprovacoes.lista()[0].id, aprovar: true }, { cookie })).codigo, 200);
  assert.equal(await pedido, "aprovado");
  assert.equal((await chamar(FORA, "/voz/transcrever", {}, { cookie, "content-type": "audio/wav" })).codigo, 415); // passou pela porta; o áudio é que não serve
  assert.equal((await chamar(FORA, "/voz/transcrever", {}, { cookie, "content-type": "audio/wav", origin: undefined })).codigo, 403);
  for (const c of ["/motor/aparelhos/codigo", "/motor/aparelhos/remover"]) assert.equal((await chamar(FORA, c, {}, { cookie })).codigo, 403, c);
  assert.equal((await chamar(FORA, "/motor/aparelhos", undefined, { cookie })).codigo, 403);
});

test("remover corta na hora a conexão aberta; sair vale só para o próprio aparelho", async () => {
  const [um, outro] = [await autorizar(), await autorizar()];
  let recebido = "";
  const caiu = new Promise<void>((ok) => {
    request({ host: "127.0.0.1", port: FORA, path: "/motor/eventos", headers: { host: CASA, "tailscale-user-login": DONO, cookie: um } },
      (res) => { res.on("data", (p) => (recebido += p)).on("error", () => {}).on("close", ok); }).end();
  });
  while (!recebido.includes("event: vivo")) await new Promise((r) => setTimeout(r, 10));
  assert.match(recebido, /^retry: 1000\nevent: estado/);
  const { aparelhos } = JSON.parse((await chamar(AQUI, "/motor/aparelhos")).texto);
  assert.equal((await chamar(AQUI, "/motor/aparelhos/remover", { id: aparelhos.at(-2).id })).codigo, 200);
  await caiu;
  assert.equal((await chamar(FORA, "/motor/acesso", undefined, { cookie: um })).codigo, 401);
  assert.equal((await chamar(FORA, "/motor/acesso", undefined, { cookie: outro })).codigo, 200);
  assert.match((await chamar(FORA, "/motor/sair", {}, { cookie: outro })).cookie, /Max-Age=0/);
  assert.equal((await chamar(FORA, "/motor/acesso", undefined, { cookie: outro })).codigo, 401);
});

test("sem remoto.json não há porta de fora nem código", async (t) => {
  const registro = t.mock.method(console, "log", () => {});
  const s = criarMotor({ portas: [5193], dados: `${pasta}/dados2/`, site, transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }) });
  await s.ligar();
  try {
    assert.equal((await chamar(5193, "/motor/aparelhos/codigo", {})).codigo, 409);
    assert.deepEqual(JSON.parse((await chamar(5193, "/motor/aparelhos")).texto), { endereco: null, codigo: null, aparelhos: [] });
    assert.deepEqual(registro.mock.calls.map((c) => c.arguments[0]), ["Cortana em http://localhost:5193"]);
  } finally { s.desligar(); }
});

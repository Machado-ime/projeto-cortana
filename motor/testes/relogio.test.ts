// As medidas do relógio chegando do telefone. Todos os números, chaves e endereços são inventados.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { chave } from "../../frontend/src/motor/tarefas.ts";
import { OpenProject } from "../openproject.ts";
import { Recebidos } from "../recebidos.ts";
import { Relogio, ROTA } from "../relogio.ts";
import { AVISO_DA_PAUSA, AVISO_DO_EXEMPLO, AVISO_DOS_REAIS } from "../saude.ts";
import { criarMotor } from "../servidor.ts";

const pasta = mkdtempSync(`${tmpdir()}/relogio-`);
const AGORA = new Date("2026-12-27T14:30"), HOJE = "2026-12-27", ONTEM = "2026-12-26";
const as = (quando: string) => new Date(quando).toISOString();
const bate = (id: string, quando: string, bpm: number) => ({ uuid: `${id}#${Date.parse(quando)}`, time: as(quando), bpm });
let vezes = 0;
const novo = () => { const r = new Recebidos(`${pasta}/${++vezes}.db`); return { r, manda: (d: object) => r.receber({ source: "health_connect", ...d }, AGORA.getTime()), dia: async (data = HOJE) => (await r.ler(58, AGORA)).find((d) => d.data === data)! }; };

test("um envio vira os dias do painel, e o que não foi medido fica de fora", async () => {
  const { r, manda, dia } = novo();
  assert.equal(r.temDados(), false);
  manda({
    sequence: 1,
    daily_totals: [{ date: HOJE, steps: 4321, distance_meters: 3000.5 }, { date: ONTEM, steps: 9876 }],
    heart_rate: [bate("a", `${HOJE}T02:10`, 51), bate("a", `${HOJE}T02:40`, 58), bate("a", `${HOJE}T08:05`, 130), bate("a", `${HOJE}T08:20`, 150)],
    resting_heart_rate: [{ uuid: "r", time: as(`${HOJE}T07:00`), bpm: 57 }],
    heart_rate_variability: [{ uuid: "v1", time: as(`${HOJE}T01:00`), heart_rate_variability_millis: 40 }, { uuid: "v2", time: as(`${HOJE}T03:00`), heart_rate_variability_millis: 50 }, { uuid: "v3", time: as(`${HOJE}T12:00`), heart_rate_variability_millis: 90 }],
    oxygen_saturation: [{ uuid: "o", time: as(`${ONTEM}T12:00`), percentage: 97 }],
    blood_pressure: [{ uuid: "p", time: as(`${HOJE}T09:00`), systolic: 121, diastolic: 78 }],
    weight: [{ uuid: "k", time: as(`${HOJE}T06:50`), kilograms: 75.4 }],
    sleep: [{ uuid: "s", session_end_time: as(`${HOJE}T06:30`), duration_seconds: 7.5 * 3600, stages: [
      { stage: "light", start_time: as(`${ONTEM}T23:10`), end_time: as(`${HOJE}T01:00`) }, { stage: "deep", start_time: as(`${HOJE}T01:00`), end_time: as(`${HOJE}T03:00`) },
      { stage: "rem", start_time: as(`${HOJE}T03:20`), end_time: as(`${HOJE}T06:30`) }] },
    { uuid: "cochilo", session_end_time: as(`${HOJE}T13:30`), duration_seconds: 1800, stages: [] }],
    exercise: [{ uuid: "e", type: "56", name: "running", start_time: as(`${HOJE}T08:00`), end_time: as(`${HOJE}T08:40`), duration_seconds: 2400, kcal: 312.4 }, { uuid: "f", type: "0", name: "other_workout", title: "Remada\n", start_time: as(`${HOJE}T10:00`), end_time: as(`${HOJE}T10:10`), duration_seconds: 600 }],
    nutrition: [{ uuid: "n", name: "não interessa" }],
  });
  assert.deepEqual(await dia(), {
    data: HOJE, minima: 78,
    valores: { sono: 420, variabilidade: 45, repouso: 57, peso: 75.4, pressao: 121, passos: 4321 },
    sono: { de: "23:00", trechos: [{ fase: "acordado", minutos: 10 }, { fase: "leve", minutos: 110 }, { fase: "profundo", minutos: 120 }, { fase: "acordado", minutos: 20 }, { fase: "rem", minutos: 190 }] },
    batimentos: [{ hora: 2, menor: 51, maior: 58 }, { hora: 8, menor: 130, maior: 150 }],
    treinos: [{ nome: "Corrida", de: "08:00", minutos: 40, kcal: 312, media: 140 }, { nome: "Remada", de: "10:00", minutos: 10 }],
  });
  assert.deepEqual((await dia(ONTEM)).valores, { oxigenio: 97, passos: 9876 }); // sem noite medida, vale a média do dia
  assert.equal(statSync(`${pasta}/${vezes}.db`).mode & 0o777, 0o600);
  assert.ok(new Recebidos(`${pasta}/${vezes}.db`).temDados()); // sobrevive ao reinício
});

test("repetir não duplica, o atrasado não desfaz o novo, e o apagado sai", async () => {
  const { manda, dia } = novo(), passos = (steps: number) => [{ date: HOJE, steps }];
  const primeiro = { sequence: 5, daily_totals: passos(100), heart_rate: [bate("a", `${HOJE}T10:00`, 70), bate("a", `${HOJE}T10:01`, 90), bate("ab", `${HOJE}T11:00`, 80)], weight: [{ uuid: "k", time: as(`${HOJE}T07:00`), kilograms: 75 }] };
  manda(primeiro); manda(primeiro);
  manda({ sequence: 6, daily_totals: passos(300), weight: [{ uuid: "k", time: as(`${HOJE}T07:00`), kilograms: 74 }], deleted_records: [{ type: "heart_rate", uuid: "a" }, { type: "xx'; drop table medidas", uuid: "a" }] });
  manda({ ...primeiro, sequence: 4 }); // ficou preso no telefone e chegou depois
  const d = await dia();
  assert.deepEqual([d.valores.passos, d.valores.peso, d.batimentos], [300, 74, [{ hora: 11, menor: 80, maior: 80 }]]);
  manda({ sequence: 7, heart_rate: [bate("a", `${HOJE}T10:00`, 71)] }); // o mesmo registro pode voltar a existir
  assert.equal((await dia()).batimentos.length, 2);
});

test("outro telefone, que conta do começo, também atualiza", async () => {
  const { r, manda, dia } = novo();
  manda({ sequence: 900, daily_totals: [{ date: HOJE, steps: 100 }] });
  r.recomecar();
  manda({ sequence: 1, daily_totals: [{ date: HOJE, steps: 250 }] });
  assert.equal((await dia()).valores.passos, 250);
  r.apagar();
  assert.deepEqual([r.temDados(), r.recebido, existsSync(`${pasta}/${vezes}.db`)], [false, undefined, false]);
});

test("valor impossível, sem código, velho ou do futuro fica de fora; sono sem fases traz só a duração", async () => {
  const { r, manda, dia } = novo(), t = as(`${HOJE}T10:00`);
  assert.equal(manda({ heart_rate: [{ uuid: "a", time: t, bpm: 0 }, { uuid: "b", time: t, bpm: "80" }, { time: t, bpm: 80 }, { uuid: "c", time: "ontem", bpm: 80 }, { uuid: "d", time: as("2024-01-01T10:00"), bpm: 80 }, { uuid: "e", time: as("2027-02-01T10:00"), bpm: 80 }, null, 3], weight: "75", daily_totals: [{ date: "hoje", steps: 1 }, { date: HOJE, steps: -1 }] }), 0);
  assert.equal(r.temDados(), false); // nada que sirva: a tela continua no exemplo
  manda({ sleep: [{ uuid: "s", session_end_time: as(`${HOJE}T06:00`), duration_seconds: 6 * 3600, stages: [] }] });
  const d = await dia();
  assert.deepEqual([d.valores.sono, d.sono], [360, undefined]);
});

test("número absurdo, palavra do JavaScript ou dia que não chegou não entram nem derrubam o envio", async () => {
  const { r, manda, dia } = novo(), as10 = as(`${HOJE}T10:00`), as11 = as(`${HOJE}T11:00`);
  const treino = (uuid: string, resto: object) => ({ uuid, start_time: as10, end_time: as11, ...resto });
  manda({ daily_totals: [{ date: HOJE, steps: 5000 }] });
  assert.equal(manda({ daily_totals: [1e6, 9e15, 1e17, 1e300, 1.5].map((steps) => ({ date: HOJE, steps })).concat({ date: "2030-01-01", steps: 10 }), deleted_records: [{ type: "constructor", uuid: "a" }, { type: "weight", uuid: "a".repeat(201) }] }), 0);
  assert.equal(manda({
    exercise: [treino("a", { name: "constructor", title: "Remada", kcal: 1e300 }), treino("b", { name: "running", kcal: 300 })],
    sleep: [{ uuid: "s", session_end_time: as(`${HOJE}T06:00`), duration_seconds: 7200, stages: [{ stage: "constructor", start_time: as(`${HOJE}T04:00`), end_time: as(`${HOJE}T05:00`) }, { stage: "deep", start_time: as(`${HOJE}T05:00`), end_time: as(`${HOJE}T06:00`) }] }],
  }), 3);
  const d = await dia();
  assert.deepEqual(d.treinos, [{ nome: "Remada", de: "10:00", minutos: 60 }, { nome: "Corrida", de: "10:00", minutos: 60, kcal: 300 }]);
  assert.deepEqual([d.valores, d.sono?.trechos], [{ passos: 5000, sono: 60 }, [{ fase: "acordado", minutos: 60 }, { fase: "profundo", minutos: 60 }]]);
  r.desligar();
  const b = new DatabaseSync(`${pasta}/${vezes}.db`);
  assert.deepEqual([b.prepare("select count(*) as n from passos").get()!.n, b.prepare("select count(*) as n from apagadas").get()!.n], [1, 0]);
  b.close();
});

test("a chave nova só vale por 15 minutos e só toma o lugar da anterior quando é usada", () => {
  let agora = 1_000_000;
  const arquivo = `${pasta}/relogio.json`, r = new Relogio(arquivo, () => agora), corpo = Buffer.from("{}");
  const assinar = (segredo: string, b = corpo) => `sha256=${createHmac("sha256", segredo).update(b).digest("hex")}`;
  const novo = () => { r.novoCodigo(); return r.ver("casa.exemplo.ts.net").codigo!; };
  assert.equal(r.aceita, false);
  const um = novo();
  assert.equal(um.link, `lifedashboard://pair#v=1&url=https%3A%2F%2Fcasa.exemplo.ts.net%2Fmotor%2Fsaude%2Freceber&secret=${um.segredo}&name=Cortana&sources=health_connect`);
  assert.equal(existsSync(arquivo), false);
  assert.equal(r.conferir(corpo, assinar("outra")), undefined);
  assert.equal(r.conferir(Buffer.from("{ }"), assinar(um.segredo)), undefined);
  for (const ruim of [undefined, "", "sha256=", ["x"], assinar(um.segredo).slice(7)]) assert.equal(r.conferir(corpo, ruim), undefined);
  assert.equal(r.conferir(corpo, assinar(um.segredo)), "nova");
  assert.equal(statSync(arquivo).mode & 0o777, 0o600);
  const vencida = novo();
  agora += 15 * 60_000;
  assert.equal(r.conferir(corpo, assinar(vencida.segredo)), undefined);
  assert.equal(r.conferir(corpo, assinar(um.segredo)), "atual");
  const dois = novo();
  assert.equal(new Relogio(arquivo, () => agora).conferir(corpo, assinar(um.segredo)), "atual"); // sobrevive ao reinício
  assert.equal(r.conferir(corpo, assinar(dois.segredo)), "nova");
  assert.equal(r.conferir(corpo, assinar(um.segredo)), undefined);
  assert.ok(!JSON.stringify(r.ver("x.y")).includes(dois.segredo)); // depois de usada, não aparece mais
  r.desligar();
  assert.deepEqual([r.aceita, existsSync(arquivo)], [false, false]);
});

const [AQUI, FORA] = [5185, 5184], CASA = "casa.exemplo.ts.net", DONO = "dono@exemplo.com";
let regras = "";
const claude = ({ options }: { options: { systemPrompt: { prompt: string } } }) => (async function* () { regras = options.systemPrompt.prompt; yield { type: "result", subtype: "success", is_error: false, session_id: "s", num_turns: 1, duration_ms: 1, total_cost_usd: 0, result: "ok" }; })();
const m = criarMotor({ saudeNaTela: true, portas: [AQUI], dados: `${pasta}/dados/`, motor: claude as never, transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }), remoto: { endereco: CASA, usuario: DONO, porta: FORA } });
await m.ligar();
after(() => m.desligar());

function chamar(porta: number, caminho: string, corpo?: string, cab: Record<string, string | undefined> = {}): Promise<{ codigo: number; dados: any }> {
  const headers: Record<string, string | undefined> = { host: porta === FORA ? CASA : `localhost:${porta}`, ...(porta === FORA && { "tailscale-user-login": DONO }), ...cab };
  for (const k of Object.keys(headers)) if (headers[k] === undefined) delete headers[k];
  return new Promise((ok, falha) => {
    const r = request({ host: "127.0.0.1", port: porta, path: caminho, method: corpo === undefined ? "GET" : "POST", headers: headers as Record<string, string> },
      (res) => { let t = ""; res.on("data", (p) => (t += p)).on("end", () => ok({ codigo: res.statusCode!, dados: JSON.parse(t) })).on("error", falha); });
    r.on("error", falha).end(corpo);
  });
}
/** O que o motor escreve no registro enquanto isto roda. */
async function registro(fazer: () => unknown): Promise<string> {
  const { warn, error } = console, linhas: string[] = [];
  console.warn = console.error = (...x: unknown[]) => void linhas.push(x.join(" "));
  try { await fazer(); } finally { Object.assign(console, { warn, error }); }
  return linhas.join("\n");
}
const aqui = (acao: string) => chamar(AQUI, "/motor/aparelhos/relogio", JSON.stringify({ acao }), { origin: `http://localhost:${AQUI}`, "content-type": "application/json" });
/** Como o app manda: sem origem, sem cookie e com o charset. */
const enviar = (segredo: string, dados: unknown, cab: Record<string, string | undefined> = {}, porta = FORA) => {
  const corpo = typeof dados === "string" ? dados : JSON.stringify(dados);
  return chamar(porta, ROTA, corpo, { "content-type": "application/json; charset=utf-8", "x-signature": `sha256=${createHmac("sha256", segredo).update(corpo).digest("hex")}`, ...cab });
};

test("no motor: do QR code à medida na tela", async () => {
  const dia = chave(new Date()), medidas = { source: "health_connect", sequence: 1, daily_totals: [{ date: dia, steps: 777 }] };
  assert.equal((await enviar("x", medidas)).codigo, 401); // ninguém ligado ainda
  assert.equal((await aqui("ligar")).codigo, 200);
  const { codigo } = (await chamar(AQUI, "/motor/aparelhos/relogio")).dados, segredo = codigo.segredo;
  assert.equal(codigo.endereco, `https://${CASA}${ROTA}`);

  assert.equal((await enviar("outra", medidas)).codigo, 401);
  for (const cab of [{ "tailscale-user-login": undefined }, { "tailscale-user-login": "outro@exemplo.com" }, { host: "malvado.com" }, { origin: "https://malvado.com" }]) assert.equal((await enviar(segredo, medidas, cab)).codigo, 403, JSON.stringify(cab));
  assert.equal((await enviar(segredo, medidas, { "content-length": "99999999" })).codigo, 413);
  assert.notEqual((await enviar(segredo, medidas, {}, AQUI)).codigo, 200); // só pela porta de fora

  assert.equal((await enviar(segredo, { test: true, source: "health_connect" })).codigo, 200);
  assert.equal((await enviar(segredo, { ...medidas, source: "screen_time" })).codigo, 200);
  assert.equal((await chamar(AQUI, "/motor/saude")).dados.origem.exemplo, true); // teste não é medida
  await m.receber("pergunta-1", "oi");
  assert.deepEqual([regras.includes(AVISO_DO_EXEMPLO), regras.includes(AVISO_DOS_REAIS)], [true, false]);

  assert.equal((await enviar(segredo, medidas)).codigo, 200);
  const { origem, dias } = (await chamar(AQUI, "/motor/saude")).dados;
  assert.deepEqual([origem.exemplo, origem.recebido > 0, dias.length, dias.at(-1).valores, dias.at(-2).valores], [false, true, 58, { passos: 777 }, {}]);
  await m.receber("pergunta-2", "oi");
  assert.deepEqual([regras.includes(AVISO_DO_EXEMPLO), regras.includes(AVISO_DOS_REAIS), regras.includes("777")], [false, true, false]);
  assert.equal((await enviar(segredo, "[1]")).codigo, 400);
  assert.equal((await enviar(segredo, "{")).codigo, 400);

  // A chave só entrega: não lê nada, e de fora ninguém mexe nela.
  assert.equal((await chamar(FORA, "/motor/saude", undefined, { "x-signature": "sha256=" })).codigo, 401);
  assert.ok([401, 403].includes((await chamar(FORA, "/motor/aparelhos/relogio")).codigo));
  assert.ok(!JSON.stringify((await chamar(AQUI, "/motor/aparelhos/relogio")).dados).includes(segredo));

  assert.equal((await aqui("desligar")).codigo, 200);
  assert.equal((await enviar(segredo, medidas)).codigo, 401);
  assert.equal((await chamar(AQUI, "/motor/saude")).dados.origem.exemplo, false); // as medidas ficam até ele mandar apagar
  assert.equal((await aqui("apagar")).codigo, 200);
  assert.equal((await chamar(AQUI, "/motor/saude")).dados.origem.exemplo, true);
  assert.equal((await aqui("outra")).codigo, 400);
});

test("parar de receber: nada é guardado, nada se perde, e um reinício não volta sozinho", async () => {
  const dia = chave(new Date()), envio = (steps: number, sequence: number) => ({ source: "health_connect", sequence, daily_totals: [{ date: dia, steps }] });
  const passos = async () => { const { origem, dias } = (await chamar(AQUI, "/motor/saude")).dados; return [origem.pausado, dias.at(-1).valores.passos]; };
  await aqui("pausar"); // sem telefone ligado, não há o que parar
  await aqui("ligar");
  const { segredo } = (await chamar(AQUI, "/motor/aparelhos/relogio")).dados.codigo;
  assert.equal((await enviar(segredo, envio(100, 1))).codigo, 200);
  assert.equal((await aqui("pausar")).codigo, 200);
  assert.equal((await enviar(segredo, envio(200, 2))).codigo, 403); // o app guarda o que recebe 403 (docs/webhook.md dele)
  assert.equal((await enviar("outra", envio(200, 2))).codigo, 401); // quem não tem a chave não fica sabendo
  assert.deepEqual(await passos(), [true, 100]);
  assert.equal(new Relogio(`${pasta}/dados/relogio.json`).pausado, true);
  await m.receber("pergunta-3", "oi");
  assert.equal(regras.includes(AVISO_DA_PAUSA), true);
  assert.equal((await aqui("voltar")).codigo, 200);
  assert.equal((await enviar(segredo, envio(200, 2))).codigo, 200);
  assert.deepEqual(await passos(), [undefined, 200]);
  await aqui("pausar"); await aqui("ligar"); // ligar outro telefone também volta a receber
  assert.equal((await enviar((await chamar(AQUI, "/motor/aparelhos/relogio")).dados.codigo.segredo, envio(300, 1))).codigo, 200);
  assert.deepEqual(await passos(), [undefined, 300]);
  await aqui("desligar"); await aqui("apagar");
});

test("vários envios gigantes de uma vez não enchem a memória, e o seguinte entra", { timeout: 10_000 }, async () => {
  await aqui("ligar");
  const { segredo } = (await chamar(AQUI, "/motor/aparelhos/relogio")).dados.codigo, doze = Buffer.alloc(12 * 1024 * 1024, " ");
  // Três de 12 MB, que não terminam: o motor corta um deles sem esperar o fim.
  const presos = [1, 2, 3].map(() => request({ host: "127.0.0.1", port: FORA, path: ROTA, method: "POST", headers: { host: CASA, "tailscale-user-login": DONO } }));
  const cortado = await Promise.race(presos.map((r) => new Promise((ok) => { r.on("response", (res) => ok(res.statusCode)).on("error", () => {}); r.write(doze); })));
  assert.equal(cortado, 400);
  await Promise.all(presos.map((r) => new Promise((ok) => r.on("close", ok).destroy())));
  await new Promise((ok) => setTimeout(ok, 50));
  assert.equal((await enviar(segredo, " ".repeat(15 * 1024 * 1024) + JSON.stringify({ test: true }))).codigo, 200); // o espaço dos três voltou
});

test("o registro não traz medida nem pedaço da chave", async () => {
  await aqui("ligar");
  await enviar((await chamar(AQUI, "/motor/aparelhos/relogio")).dados.codigo.segredo, { source: "health_connect", daily_totals: [{ date: chave(new Date()), steps: 777 }] });
  const b = new DatabaseSync(`${pasta}/dados/saude.db`);
  b.exec("update passos set total = 77777777777777777"); // o SQLite põe o número no texto do erro
  b.close();
  assert.equal(await registro(async () => assert.equal((await chamar(AQUI, "/motor/saude")).codigo, 502)), "Saúde: ERR_OUT_OF_RANGE");
  writeFileSync(`${pasta}/torto.json`, "chave-inventada");
  assert.doesNotMatch(await registro(() => new Relogio(`${pasta}/torto.json`)), /inventada/);
  await aqui("apagar");
});

test("arquivo estragado aparece como falha, e não como números inventados", async () => {
  writeFileSync(`${pasta}/dados/saude.db`, "isto não é um banco de dados".repeat(50));
  const r = await chamar(AQUI, "/motor/saude");
  assert.deepEqual([r.codigo, r.dados], [502, { erro: "Não consegui ler os dados de saúde." }]);
  assert.match(readFileSync(`${pasta}/dados/saude.db`, "utf-8"), /^isto/); // nada foi apagado
});

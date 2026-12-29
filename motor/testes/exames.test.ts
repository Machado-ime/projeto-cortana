// A aba Medidas da Nutrição, com resultados inventados. Nunca ponha aqui um exame de verdade.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { AVISO_DOS_EXAMES, lerExames } from "../exames.ts";
import { OpenProject } from "../openproject.ts";
import { criarMotor } from "../servidor.ts";

const pasta = `${mkdtempSync(`${tmpdir()}/exames-`)}/`, arquivo = `${pasta}exames.json`, PORTA = 5183;
const BOM = { meta: { gordura: [10, 20] }, medicoes: [{ data: "2031-02-01", valores: { peso: 61.5 } }, { data: "2030-01-01", valores: { peso: 60, imc: 20 }, nota: "x" }], laudos: [{ data: "2031-02-01", nome: "Laudo", itens: [{ nome: "Água", valor: "50%" }] }] };
const gravar = (x: unknown) => writeFileSync(arquivo, typeof x === "string" ? x : JSON.stringify(x));

test("lê em ordem de data; sem arquivo não há exames; com erro, falha sem mostrar o conteúdo", () => {
  assert.equal(lerExames(arquivo), null);
  gravar(BOM);
  assert.deepEqual(lerExames(arquivo)!.medicoes.map((m) => m.data), ["2030-01-01", "2031-02-01"]);
  for (const ruim of ["segredo{", "null", {}, { ...BOM, medicoes: [{ data: "ontem", valores: {} }] }, { ...BOM, medicoes: [{ data: "2030-01-01", valores: { peso: "60" } }] }, { ...BOM, medicoes: [{ data: "2030-01-01", valores: { segredo: 1 } }] }, { ...BOM, laudos: [{ data: "2030-01-01", nome: "a", itens: [{ nome: "b" }] }] }]) {
    gravar(ruim);
    assert.throws(() => lerExames(arquivo), (e: Error) => /^exames\.json (não abre|fora do formato)$/.test(e.message), JSON.stringify(ruim));
  }
  rmSync(arquivo);
});

test("no motor: a tela recebe, a Cortana só sabe que existem, e outro site não lê", async () => {
  let regras = "";
  const claude = ({ options }: { options: { systemPrompt: { prompt: string } } }) => (async function* () { regras = options.systemPrompt.prompt; yield { type: "result", subtype: "success", is_error: false, session_id: "s", num_turns: 1, duration_ms: 1, total_cost_usd: 0, result: "ok" }; })();
  const m = criarMotor({ portas: [PORTA], dados: pasta, motor: claude as never, transcricao: { transcrever: async () => "" }, openproject: new OpenProject({ arquivo: "/nao-existe" }), remoto: undefined });
  await m.ligar();
  after(() => m.desligar());
  const ler = (headers = {}) => fetch(`http://localhost:${PORTA}/motor/exames`, { headers });
  assert.equal(await (await ler()).json(), null);
  await m.receber("pergunta-1", "oi");
  assert.equal(regras.includes(AVISO_DOS_EXAMES), false);
  gravar(BOM);
  assert.equal((await (await ler()).json()).medicoes[1].valores.peso, 61.5);
  await m.receber("pergunta-2", "oi");
  assert.deepEqual([regras.includes(AVISO_DOS_EXAMES), regras.includes("61.5"), regras.includes("61,5")], [true, false, false]);
  assert.equal((await ler({ origin: "http://malvado.com" })).status, 403);
  gravar("{");
  assert.deepEqual([(await ler()).status, await (await ler()).json()], [502, { erro: "Não consegui ler os exames." }]);
});

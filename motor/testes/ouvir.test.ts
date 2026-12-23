import assert from "node:assert/strict";
import { test } from "node:test";
import { Transcricao } from "../ouvir.ts";
import { Programa } from "../programa.ts";

const reserva = { transcrever: async () => "do Whisper" };
const sinal = () => new AbortController().signal;
const rapido = (pedir: () => Promise<Buffer>, aberto = false) => ({ pedir, aberto, aquecer: async () => {}, manter: async () => {}, desligar: () => {} });

test("ouvir: usa o rápido; sem memória ou com falha, usa a reserva", async () => {
  const bom = async () => Buffer.from(" Cortana, bom dia. ");
  const t = (r: ReturnType<typeof rapido>, gb: number) => new Transcricao("/nao/existe", reserva, r, () => gb * 1024 ** 3).transcrever(Buffer.alloc(8), sinal());
  assert.equal(await t(rapido(bom), 4), "Cortana, bom dia.");
  assert.equal(await t(rapido(bom), 1), "do Whisper");
  assert.equal(await t(rapido(bom, true), 1), "Cortana, bom dia."); // já está na memória
  assert.equal(await t(rapido(async () => { throw new Error("caiu"); }), 4), "do Whisper");
  assert.equal(await new Transcricao("/nao/existe", reserva).transcrever(Buffer.alloc(8), sinal()), "do Whisper");
});

test("programa: um pedido por vez, e volta a abrir depois de cair", async () => {
  const eco = "const e=(b)=>{const t=Buffer.alloc(4);t.writeUInt32BE(b.length);process.stdout.write(Buffer.concat([t,b]))};e(Buffer.from('pronta'));process.stdin.on('data',d=>String(d)==='cai'?process.exit(1):setTimeout(()=>e(d),20))";
  const p = new Programa(() => [process.execPath, "-e", eco], "Parou.");
  assert.deepEqual((await Promise.all([p.pedir("um"), p.pedir("dois")])).map(String), ["um", "dois"]);
  await assert.rejects(p.pedir("cai"), /Parou/);
  assert.equal(String(await p.pedir("de novo")), "de novo");
  p.desligar();
  await p.manter(2 * 1024 ** 3);
  assert.equal(p.aberto, false); // pouca memória: não abre à toa
  await p.manter(3 * 1024 ** 3);
  assert.equal(p.aberto, true);
  p.desligar();
  assert.equal(p.aberto, false);
});

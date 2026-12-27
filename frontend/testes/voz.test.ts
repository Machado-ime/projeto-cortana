import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { atender, conferirWav, limpar, pedidoDaPagina, Whisper } from "../servidor/transcricao";
import { ajustesDoMicrofone, montarWav } from "../src/voz/gravador";

const wav = async (segundos: number) => Buffer.from(await montarWav([new Float32Array(segundos * 16_000).fill(0.5)]).arrayBuffer());

describe("voz", () => {
  it("o WAV gravado pela página é aceito pelo adaptador", async () => {
    expect(conferirWav(await wav(1.5))).toBe(1.5);
    expect(Buffer.from(await montarWav([new Float32Array([2, -2])]).arrayBuffer()).readInt16LE(44)).toBe(32767); // sem estourar
  });
  it("no Android, não pede o cancelamento de eco, que poria o telefone em modo de chamada", () => {
    expect(ajustesDoMicrofone("Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0.0.0 Mobile")).toMatchObject({ echoCancellation: false, noiseSuppression: true, autoGainControl: true });
    expect(ajustesDoMicrofone("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0").echoCancellation).toBe(true);
  });
  it("recusa formatos errados e gravações longas demais", async () => {
    const taxa = await wav(1); taxa.writeUInt32LE(44_100, 24);
    for (const ruim of [Buffer.alloc(0), Buffer.alloc(5_000, 7), (await wav(1)).subarray(0, 900), taxa]) expect(() => conferirWav(ruim)).toThrow(/formato/);
    const longo = await wav(123);
    expect(() => conferirWav(longo)).toThrow(/2 minutos/);
  });
  it("descarta o que não é fala", () => {
    for (const nada of ["[MÚSICA DE FUNDO]", " (risos) ", "...", "♪ ♪", ""]) expect(limpar(nada)).toBe("");
    expect(limpar(" Cortana,\n bom dia. [ruído]")).toBe("Cortana, bom dia.");
  });
  it("avisa quando o programa não está instalado", async () => {
    await expect(new Whisper("/nao/existe").transcrever(await wav(1), new AbortController().signal)).rejects.toThrow(/instalar\.sh/);
  });
});

describe("adaptador de transcrição", () => {
  const transcrever = vi.fn(async () => "oi");
  let servidor: Server, porta = 0;
  beforeAll(async () => {
    servidor = createServer((req, res) => atender({ transcrever })(req, res, () => { res.statusCode = 404; res.end(); }));
    await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
    porta = (servidor.address() as AddressInfo).port;
  });
  afterAll(() => { servidor.close(); });
  const pedir = async (corpo: Buffer, extra: Record<string, string> = {}) => fetch(`http://127.0.0.1:${porta}/voz/transcrever`, {
    method: "POST", body: new Uint8Array(corpo), headers: { "Content-Type": "audio/wav", Origin: `http://127.0.0.1:${porta}`, ...extra },
  });

  it("devolve o texto à própria página", async () => {
    const r = await pedir(await wav(1));
    expect([r.status, await r.json()]).toEqual([200, { texto: "oi" }]);
  });
  it("não chama o modelo para outro site, formato errado ou toque acidental", async () => {
    transcrever.mockClear();
    expect((await pedir(await wav(1), { Origin: "http://site-qualquer.com" })).status).toBe(403);
    expect((await pedir(await wav(1), { "Content-Type": "text/plain" })).status).toBe(403);
    expect((await pedir(Buffer.from("lixo"))).status).toBe(415);
    expect(await (await pedir(await wav(0.1))).json()).toEqual({ texto: "" });
    expect(transcrever).not.toHaveBeenCalled();
    expect(pedidoDaPagina({ host: "malicioso.com:5173", origin: "http://malicioso.com:5173", "content-type": "audio/wav" }, 5173)).toBe(false);
  });
});

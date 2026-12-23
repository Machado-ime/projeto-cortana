// Roda o detector fora da tela, para não travar nada. O som do ambiente entra
// aqui, vira notas e é esquecido: nada é guardado nem sai do navegador.

import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { BLOCO, Detector, type Modelos } from "./detector";

ort.env.wasm.wasmPaths = { wasm };
ort.env.wasm.numThreads = 1;

const NOMES: Record<keyof Modelos, string> = { mel: "melspectrogram", base: "embedding_model", cortana: "cortana", fala: "silero_vad" };

async function abrir(): Promise<Detector> {
  const pares = await Promise.all(Object.entries(NOMES).map(async ([papel, nome]) => {
    const r = await fetch(`/voz/ativacao/${nome}.onnx`);
    if (!r.ok) throw new Error((await r.json().catch(() => ({})) as { erro?: string }).erro ?? "Não consegui carregar a escuta.");
    return [papel, await ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()))] as const;
  }));
  return new Detector(ort, Object.fromEntries(pares) as Modelos);
}

const pronto = abrir().then(async (d) => { await d.aquecer(); return d; });
let fila: Promise<unknown> = pronto.then(() => postMessage({ tipo: "pronto" }), (e: Error) => postMessage({ tipo: "erro", motivo: e.message }));

onmessage = ({ data }: MessageEvent<Float32Array | "zerar">) => {
  fila = fila.then(async () => {
    const d = await pronto;
    if (data === "zerar") await d.aquecer();
    else if (data.length === BLOCO) postMessage({ tipo: "nota", ...(await d.ouvir(data)) });
  }).catch(() => postMessage({ tipo: "erro", motivo: "A escuta parou. Ligue de novo." }));
};

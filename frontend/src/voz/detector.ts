// O ouvido da ativação: recebe o som do microfone em blocos de 80 ms e diz
// se a palavra "Cortana" acabou de ser dita e se há fala. Não guarda nem envia som.
// São os modelos do openWakeWord mais um modelo próprio, treinado em voz/ativacao/.

import type { InferenceSession, Tensor } from "onnxruntime-web";

export const BLOCO = 1280; // 80 ms a 16 kHz
const SOBRA = 480; // som anterior que o espectro precisa
const QUADROS = 76, FAIXAS = 32, JANELAS = 16, NUMEROS = 96;

type Ort = { Tensor: typeof Tensor };
export type Modelos = { mel: InferenceSession; base: InferenceSession; cortana: InferenceSession; fala: InferenceSession };
export type Nota = { palavra: number; fala: number };

export class Detector {
  private readonly ort: Ort;
  private readonly m: Modelos;
  private som = new Float32Array(SOBRA + BLOCO);
  private espectro = new Float32Array(QUADROS * FAIXAS);
  private janelas = new Float32Array(JANELAS * NUMEROS);
  private h!: Tensor;
  private c!: Tensor;

  constructor(ort: Ort, modelos: Modelos) {
    this.ort = ort;
    this.m = modelos;
    this.zerar();
  }

  /** Esquece o que ouviu e enche a memória de silêncio, para já poder reconhecer. */
  async aquecer(): Promise<void> {
    this.zerar();
    for (let i = 0; i < JANELAS + QUADROS / 8; i++) await this.ouvir(new Float32Array(BLOCO).map(() => (Math.random() - 0.5) / 5_000));
  }

  private zerar(): void {
    this.som.fill(0);
    this.espectro.fill(0);
    this.janelas.fill(0);
    this.h = new this.ort.Tensor("float32", new Float32Array(128), [2, 1, 64]);
    this.c = new this.ort.Tensor("float32", new Float32Array(128), [2, 1, 64]);
  }

  async ouvir(bloco: Float32Array): Promise<Nota> {
    const { Tensor } = this.ort;
    this.som.copyWithin(0, BLOCO);
    for (let i = 0; i < BLOCO; i++) this.som[SOBRA + i] = bloco[i] * 32767;

    const mel = (await this.m.mel.run({ input: new Tensor("float32", this.som.slice(), [1, this.som.length]) }))[this.m.mel.outputNames[0]].data as Float32Array;
    this.espectro.copyWithin(0, mel.length);
    for (let i = 0; i < mel.length; i++) this.espectro[this.espectro.length - mel.length + i] = mel[i] / 10 + 2;

    const base = (await this.m.base.run({ input_1: new Tensor("float32", this.espectro.slice(), [1, QUADROS, FAIXAS, 1]) }))[this.m.base.outputNames[0]].data as Float32Array;
    this.janelas.copyWithin(0, NUMEROS);
    this.janelas.set(base, this.janelas.length - NUMEROS);

    const nota = (await this.m.cortana.run({ x: new Tensor("float32", this.janelas.slice(), [1, JANELAS, NUMEROS]) }))[this.m.cortana.outputNames[0]].data[0] as number;

    const v = await this.m.fala.run({ input: new Tensor("float32", bloco.slice(), [1, BLOCO]), sr: new Tensor("int64", BigInt64Array.of(16000n), []), h: this.h, c: this.c });
    const [saida, hn, cn] = this.m.fala.outputNames;
    this.h = v[hn] as Tensor;
    this.c = v[cn] as Tensor;
    return { palavra: nota, fala: v[saida].data[0] as number };
  }
}

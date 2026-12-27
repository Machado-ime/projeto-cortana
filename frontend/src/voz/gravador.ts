// Grava o microfone e entrega um WAV mono de 16 kHz, o formato do reconhecimento.
// O microfone é solto assim que a gravação termina ou é descartada.

export const TAXA = 16_000;

export function montarWav(partes: Float32Array[]): Blob {
  const total = partes.reduce((n, p) => n + p.length, 0);
  const b = new DataView(new ArrayBuffer(44 + total * 2));
  const escrever = (pos: number, s: string) => { for (let i = 0; i < s.length; i++) b.setUint8(pos + i, s.charCodeAt(i)); };
  escrever(0, "RIFF"); b.setUint32(4, 36 + total * 2, true); escrever(8, "WAVEfmt ");
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, TAXA, true); b.setUint32(28, TAXA * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
  escrever(36, "data"); b.setUint32(40, total * 2, true);
  let pos = 44;
  for (const p of partes) for (const v of p) { b.setInt16(pos, Math.max(-1, Math.min(1, v)) * 0x7fff, true); pos += 2; }
  return new Blob([b.buffer as ArrayBuffer], { type: "audio/wav" });
}

export function motivoDaFalha(erro: unknown): string {
  switch ((erro as { name?: string } | undefined)?.name) {
    case "NotAllowedError": return "O microfone não foi liberado. Permita o uso nas permissões desta página ou do aplicativo.";
    case "NotFoundError": return "Nenhum microfone foi encontrado.";
    case "NotReadableError": return "O microfone está ocupado ou bloqueado pelo sistema.";
    default: return "Não consegui abrir o microfone.";
  }
}

/** Sem um clique na página, o navegador segura o som. Espera por ele em vez de ficar surdo. */
async function acordar(contexto: AudioContext, aoEsperarToque: () => void): Promise<void> {
  const acordou = await Promise.race([contexto.resume().then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), 700))]);
  if (acordou || contexto.state === "running") return;
  aoEsperarToque();
  await new Promise<void>((ok) => {
    const tentar = () => void contexto.resume();
    const conferir = () => {
      if (contexto.state === "suspended") return;
      for (const e of ["pointerdown", "keydown"]) document.removeEventListener(e, tentar, true);
      contexto.removeEventListener("statechange", conferir);
      ok();
    };
    for (const e of ["pointerdown", "keydown"]) document.addEventListener(e, tentar, true);
    contexto.addEventListener("statechange", conferir);
    conferir();
  });
}

/**
 * No Android, o cancelamento de eco do sistema põe o telefone em modo de chamada enquanto o
 * microfone está aberto, e a fala da Cortana deixa de sair pelo alto-falante. Sem ele, o som
 * segue como música. Ruído e volume continuam tratados, pelo próprio navegador.
 */
export const ajustesDoMicrofone = (navegador: string): MediaTrackConstraints => ({ channelCount: 1, echoCancellation: !/android/i.test(navegador), noiseSuppression: true, autoGainControl: true });

/** Abre o microfone e entrega o som aos pedaços. Devolve como soltá-lo. */
export async function abrirMicrofone(aoOuvir: (parte: Float32Array) => void, aoPerder: () => void, aoEsperarToque: () => void = () => {}): Promise<{ soltar: () => void; nome: string }> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("sem microfone");
  const fluxo = await navigator.mediaDevices.getUserMedia({ audio: ajustesDoMicrofone(navigator.userAgent) });
  let contexto: AudioContext | undefined;
  const soltar = () => {
    for (const t of fluxo.getTracks()) { t.onended = null; t.stop(); }
    if (contexto && contexto.state !== "closed") void contexto.close();
  };
  try {
    contexto = new AudioContext({ sampleRate: TAXA }); // o navegador converte a taxa
    await contexto.audioWorklet.addModule("/captura.js");
    const captura = new AudioWorkletNode(contexto, "captura", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
    captura.port.onmessage = (e: MessageEvent<Float32Array>) => aoOuvir(e.data);
    contexto.createMediaStreamSource(fluxo).connect(captura);
    for (const t of fluxo.getTracks()) t.onended = aoPerder;
    await acordar(contexto, aoEsperarToque);
    return { soltar, nome: fluxo.getAudioTracks()[0]?.label ?? "" };
  } catch (erro) {
    soltar();
    throw erro;
  }
}

export type Gravacao = { terminar: () => Blob; soltar: () => void };

/** Pede o microfone e começa a gravar. aoPerder avisa se o microfone sumir no meio. */
export async function gravar(aoPerder: () => void): Promise<Gravacao> {
  const partes: Float32Array[] = [];
  const { soltar } = await abrirMicrofone((p) => partes.push(p), aoPerder);
  return { soltar, terminar: () => { soltar(); return montarWav(partes); } };
}

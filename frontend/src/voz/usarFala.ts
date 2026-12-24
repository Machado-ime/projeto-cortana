// A fala da Cortana: pede ao motor o áudio da resposta, frase por frase, e toca.
// Enquanto uma frase toca, a seguinte já está sendo preparada.

import { useCallback, useEffect, useRef, useState } from "react";

export type EstadoFala =
  | { tipo: "calada" }
  | { tipo: "preparando"; id: string }
  | { tipo: "falando"; id: string }
  | { tipo: "interrompida"; id: string }
  | { tipo: "erro"; id: string; motivo: string };

const GAVETA = "cortana-voz-ligada";

async function buscar(id: string, n: number, sinal: AbortSignal): Promise<{ som: ArrayBuffer; total: number } | undefined> {
  const r = await fetch(`/voz/fala?id=${encodeURIComponent(id)}&n=${n}`, { signal: sinal });
  if (r.status === 204) return undefined; // nada para falar, como uma resposta só com símbolos
  if (!r.ok) throw new Error((await r.json().catch(() => ({})) as { erro?: string }).erro ?? "Não consegui falar a resposta.");
  return { som: await r.arrayBuffer(), total: Number(r.headers.get("x-frases")) || 1 };
}

export function usarFala() {
  const [estado, setEstado] = useState<EstadoFala>({ tipo: "calada" });
  const [ligada, setLigada] = useState(() => localStorage.getItem(GAVETA) !== "nao");
  const contexto = useRef<AudioContext>(undefined);
  const atual = useRef<AbortController>(undefined);
  const estaLigada = useRef(ligada);
  estaLigada.current = ligada;

  const calar = useCallback(() => {
    atual.current?.abort();
    atual.current = undefined;
    setEstado({ tipo: "calada" });
  }, []);

  /** Cala a fala anterior e deixa o som pronto. O navegador só libera som depois de um clique ou tecla. */
  const preparar = useCallback(() => {
    calar();
    if (!estaLigada.current) return;
    contexto.current ??= new AudioContext();
    void contexto.current.resume();
  }, [calar]);

  const falar = useCallback((id: string) => {
    const saida = contexto.current;
    if (!estaLigada.current || !saida) return;
    atual.current?.abort(); // nunca duas falas ao mesmo tempo
    const controle = (atual.current = new AbortController());
    const { signal } = controle;
    setEstado({ tipo: "preparando", id });

    const tocar = (som: AudioBuffer) => new Promise<void>((ok) => {
      const fonte = saida.createBufferSource();
      fonte.buffer = som;
      fonte.connect(saida.destination);
      const parar = () => fonte.stop();
      fonte.onended = () => { signal.removeEventListener("abort", parar); ok(); };
      signal.addEventListener("abort", parar);
      fonte.start();
    });

    void (async () => {
      let proxima = buscar(id, 0, signal);
      for (let n = 0; ; n++) {
        const parte = await proxima;
        if (!parte || signal.aborted) break;
        const ultima = n + 1 >= parte.total;
        if (!ultima) { proxima = buscar(id, n + 1, signal); proxima.catch(() => {}); }
        const som = await saida.decodeAudioData(parte.som);
        if (signal.aborted) break;
        setEstado({ tipo: "falando", id });
        await tocar(som);
        if (ultima || signal.aborted) break;
      }
      if (!signal.aborted) setEstado({ tipo: "calada" });
    })().catch((erro: Error) => { if (!signal.aborted) setEstado({ tipo: "erro", id, motivo: erro instanceof TypeError ? "A Cortana não respondeu. O texto continua na tela." : erro.name === "EncodingError" ? "Não consegui tocar a fala. O texto continua na tela." : erro.message }); });
  }, []);

  const parar = useCallback(() => {
    atual.current?.abort();
    atual.current = undefined;
    setEstado((e) => (e.tipo === "preparando" || e.tipo === "falando" ? { tipo: "interrompida", id: e.id } : e));
  }, []);

  const alternar = useCallback(() => {
    const nova = !estaLigada.current;
    localStorage.setItem(GAVETA, nova ? "sim" : "nao");
    setLigada(nova);
    if (!nova) calar();
  }, [calar]);

  useEffect(() => () => { atual.current?.abort(); void contexto.current?.close(); }, []);

  return { estado, ligada, falar, parar, calar, preparar, alternar };
}

export type Fala = ReturnType<typeof usarFala>;

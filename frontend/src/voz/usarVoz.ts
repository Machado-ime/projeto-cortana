// O botão de microfone: gravar, transcrever e entregar o texto.
// Quem envia à Cortana é a tela, pelo mesmo caminho das mensagens digitadas.

import { useCallback, useEffect, useRef, useState } from "react";
import { tirarChamado } from "./chamado";
import { gravar, motivoDaFalha, type Gravacao } from "./gravador";

export type EstadoVoz =
  | { tipo: "inativo" }
  | { tipo: "permissao" }
  | { tipo: "gravando"; inicio: number }
  | { tipo: "transcrevendo" }
  | { tipo: "erro"; motivo: string };

export const LIMITE = 120_000;

async function transcrever(wav: Blob, sinal: AbortSignal): Promise<string> {
  const resposta = await fetch("/voz/transcrever", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav, signal: sinal })
    .catch((erro) => { if (sinal.aborted) throw erro; throw new Error("A Cortana não respondeu. Ela pode estar reiniciando; tente de novo em alguns segundos."); });
  const dados = await resposta.json().catch(() => undefined) as { texto?: string; erro?: string } | undefined;
  if (!resposta.ok || typeof dados?.texto !== "string") throw new Error(dados?.erro ?? "A transcrição não respondeu. Tente de novo.");
  return dados.texto;
}

export function usarVoz(entregar: (texto: string) => void) {
  const [estado, setEstado] = useState<EstadoVoz>({ tipo: "inativo" });
  // A vez muda a cada início ou cancelamento; o que chegar de uma vez antiga é ignorado.
  const vez = useRef(0);
  const ocupada = useRef(false);
  const gravacao = useRef<Gravacao>(undefined);
  const pedido = useRef<AbortController>(undefined);
  const destino = useRef(entregar);
  destino.current = entregar;

  const largar = useCallback(() => {
    vez.current++;
    ocupada.current = false;
    gravacao.current?.soltar();
    gravacao.current = undefined;
    pedido.current?.abort();
    pedido.current = undefined;
  }, []);

  const falhar = useCallback((motivo: string) => { largar(); setEstado({ tipo: "erro", motivo }); }, [largar]);
  const cancelar = useCallback(() => { largar(); setEstado({ tipo: "inativo" }); }, [largar]);

  const iniciar = useCallback(async () => {
    if (ocupada.current) return; // nunca duas gravações ao mesmo tempo
    ocupada.current = true;
    const minha = ++vez.current;
    setEstado({ tipo: "permissao" });
    try {
      const nova = await gravar(() => { if (vez.current === minha) falhar("O microfone foi desconectado. A gravação não foi enviada."); });
      if (vez.current !== minha) return nova.soltar();
      gravacao.current = nova;
      setEstado({ tipo: "gravando", inicio: Date.now() });
    } catch (erro) {
      if (vez.current === minha) falhar(motivoDaFalha(erro));
    }
  }, [falhar]);

  const processar = useCallback(async (wav: Blob, filtrar: (texto: string) => string | undefined) => {
    const minha = vez.current;
    const controle = (pedido.current = new AbortController());
    setEstado({ tipo: "transcrevendo" });
    try {
      const texto = await transcrever(wav, controle.signal);
      if (vez.current !== minha) return;
      const pergunta = filtrar(texto.trim());
      if (pergunta === "") return falhar("Não ouvi nenhuma fala. Nada foi enviado.");
      largar();
      setEstado({ tipo: "inativo" });
      if (pergunta) destino.current(pergunta);
    } catch (erro) {
      if (vez.current === minha) falhar(erro instanceof Error ? erro.message : "A transcrição falhou.");
    }
  }, [falhar, largar]);

  const terminar = useCallback(async () => {
    const atual = gravacao.current;
    if (!atual) return;
    gravacao.current = undefined;
    await processar(atual.terminar(), (texto) => texto);
  }, [processar]);

  /** Som já gravado pela escuta. Se o nome não estiver nele, nada é enviado. */
  const receber = useCallback((wav: Blob) => {
    if (ocupada.current) return;
    ocupada.current = true;
    vez.current++;
    void processar(wav, tirarChamado);
  }, [processar]);

  const gravando = estado.tipo === "gravando";
  useEffect(() => {
    if (!gravando) return;
    const alarme = setTimeout(() => void terminar(), LIMITE);
    return () => clearTimeout(alarme);
  }, [gravando, terminar]);

  useEffect(() => largar, [largar]); // fechou a tela, solta o microfone

  const refazer = useCallback(() => { largar(); void iniciar(); }, [largar, iniciar]);
  return { estado, iniciar, terminar, cancelar, refazer, receber };
}

export type Voz = ReturnType<typeof usarVoz>;

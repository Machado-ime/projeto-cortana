// O botão de microfone: gravar, transcrever e entregar o texto.
// Quem envia à Cortana é a tela, pelo mesmo caminho das mensagens digitadas.

import { useCallback, useEffect, useRef, useState } from "react";
import { encerraConversa, tirarChamado } from "./chamado";
import { gravar, motivoDaFalha, type Gravacao } from "./gravador";
import { anotar } from "./usarEscuta";

export type EstadoVoz =
  | { tipo: "inativo" }
  | { tipo: "permissao" }
  | { tipo: "gravando"; inicio: number }
  | { tipo: "transcrevendo" }
  | { tipo: "duvida"; texto: string } // ouviu uma chamada, mas o nome não veio na transcrição
  | { tipo: "erro"; motivo: string };

export const LIMITE = 120_000;
const DUVIDA = 12_000; // some sozinha: pode ser conversa de outra pessoa

type Filtro = (texto: string) => { pergunta: string } | { duvida: string } | undefined;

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

  const processar = useCallback(async (wav: Blob, filtrar: Filtro) => {
    const minha = vez.current;
    const controle = (pedido.current = new AbortController());
    setEstado({ tipo: "transcrevendo" });
    try {
      const texto = await transcrever(wav, controle.signal);
      if (vez.current !== minha) return;
      const r = filtrar(texto.trim());
      if (r && "pergunta" in r && !r.pergunta) return falhar("Não ouvi nenhuma fala. Nada foi enviado.");
      largar();
      setEstado(r && "duvida" in r ? { tipo: "duvida", texto: r.duvida } : { tipo: "inativo" });
      if (r && "pergunta" in r) destino.current(r.pergunta);
    } catch (erro) {
      if (vez.current === minha) falhar(erro instanceof Error ? erro.message : "A transcrição falhou.");
    }
  }, [falhar, largar]);

  const terminar = useCallback(async () => {
    const atual = gravacao.current;
    if (!atual) return;
    gravacao.current = undefined;
    await processar(atual.terminar(), (texto) => ({ pergunta: texto }));
  }, [processar]);

  /**
   * Som já gravado pela escuta. Sem o nome, nada é enviado: a tela mostra o que
   * ouviu e você decide. Na sequência de uma conversa, o nome não é exigido.
   */
  const receber = useCallback((wav: Blob, continua: boolean, forte: boolean) => {
    if (ocupada.current) return;
    ocupada.current = true;
    vez.current++;
    const comecou = Date.now();
    void processar(wav, (texto) => {
      const semNome = tirarChamado(texto, forte), segundos = +((Date.now() - comecou) / 1000).toFixed(1);
      anotar("transcrita", { continua, nome: semNome !== undefined, vazia: !texto, segundos });
      if (continua) {
        const pergunta = semNome ?? texto;
        return pergunta && !encerraConversa(pergunta) ? { pergunta } : undefined;
      }
      return semNome !== undefined ? { pergunta: semNome } : texto && forte ? { duvida: texto } : undefined; // chamada fraca sem o nome: foi engano, e nada aparece
    });
  }, [processar]);

  const gravando = estado.tipo === "gravando";
  useEffect(() => {
    if (!gravando) return;
    const alarme = setTimeout(() => void terminar(), LIMITE);
    return () => clearTimeout(alarme);
  }, [gravando, terminar]);

  const emDuvida = estado.tipo === "duvida";
  useEffect(() => {
    if (!emDuvida) return;
    const alarme = setTimeout(() => setEstado((e) => (e.tipo === "duvida" ? { tipo: "inativo" } : e)), DUVIDA);
    return () => clearTimeout(alarme);
  }, [emDuvida]);
  /** O que ela ouviu era mesmo para ela. */
  const confirmar = useCallback(() => {
    if (estado.tipo !== "duvida") return;
    setEstado({ tipo: "inativo" });
    destino.current(estado.texto);
  }, [estado]);

  useEffect(() => largar, [largar]); // fechou a tela, solta o microfone

  const refazer = useCallback(() => { largar(); void iniciar(); }, [largar, iniciar]);
  return { estado, iniciar, terminar, cancelar, refazer, receber, confirmar };
}

export type Voz = ReturnType<typeof usarVoz>;

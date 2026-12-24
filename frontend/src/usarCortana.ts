// Liga a tela ao motor da Cortana, que roda neste computador e serve esta página.
// Os avisos chegam por uma conexão aberta (/motor/eventos); os pedidos vão por POST.
// A tela só usa o que esta função devolve.

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { avancar, conversaVazia, type Antiga, type Extras } from "./motor/conversa";

export type EstadoConexao = "conectando" | "conectada" | "reconectando" | "entrar";

const SILENCIO = 60_000; // o motor dá sinal a cada 25 s

export async function pedir<T = void>(caminho: string, dados: object = {}): Promise<T> {
  const resposta = await fetch(`/motor/${caminho}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados) })
    .catch(() => { throw new Error("A Cortana não respondeu. Ela pode estar reiniciando."); });
  const lida = await resposta.json().catch(() => ({})) as T & { erro?: string };
  if (!resposta.ok) throw new Error(lida.erro ?? "A Cortana recusou o pedido.");
  return lida;
}

export async function buscar<T>(caminho: string): Promise<T> {
  const resposta = await fetch(`/motor/${caminho}`).catch(() => { throw new Error("A Cortana não respondeu. Ela pode estar reiniciando."); });
  if (!resposta.ok) throw new Error("A Cortana recusou o pedido.");
  return resposta.json();
}
export const buscarConversas = (busca: string) => buscar<Antiga[]>(`conversas?busca=${encodeURIComponent(busca)}`);

export function usarCortana() {
  const [conexao, setConexao] = useState<EstadoConexao>("conectando");
  const [conversa, acontecer] = useReducer(avancar, conversaVazia);
  const [falha, setFalha] = useState<string>();
  const [vez, setVez] = useState(0); // muda para ligar de novo depois de entrar

  useEffect(() => {
    let linha: EventSource;
    let espera: ReturnType<typeof setTimeout>;
    let ouvido = Date.now(), fechada = false;
    /** O navegador não diz por que desistiu: pergunta ao motor se é falta de autorização. */
    const desistiu = async () => {
      const r = await fetch("/motor/acesso").catch(() => undefined);
      if (fechada) return;
      if (r?.status === 401) { setConexao("entrar"); acontecer({ tipo: "sair" }); }
      else espera = setTimeout(ligar, 3_000);
    };
    const ligar = () => {
      clearTimeout(espera);
      linha?.close();
      ouvido = Date.now();
      linha = new EventSource("/motor/eventos");
      linha.addEventListener("vivo", () => { ouvido = Date.now(); });
      linha.addEventListener("estado", (e) => { ouvido = Date.now(); setConexao("conectada"); acontecer({ tipo: "estado", estado: JSON.parse(e.data) }); });
      linha.addEventListener("parcial", (e) => acontecer({ tipo: "parcial", execucao: JSON.parse(e.data) }));
      linha.onerror = () => {
        setConexao("reconectando");
        // O navegador tenta de novo sozinho, menos quando desiste de vez.
        if (linha.readyState === EventSource.CLOSED) void desistiu();
      };
    };
    ligar();
    // Rede móvel cai sem avisar, e o telefone congela a página: sem sinal, liga de novo.
    const conferir = () => {
      if (document.visibilityState === "visible" && linha.readyState !== EventSource.CLOSED && Date.now() - ouvido > SILENCIO) { setConexao("reconectando"); ligar(); }
    };
    const vigia = setInterval(conferir, 10_000);
    document.addEventListener("visibilitychange", conferir);
    return () => { fechada = true; clearTimeout(espera); clearInterval(vigia); document.removeEventListener("visibilitychange", conferir); linha.close(); };
  }, [vez]);

  // A chave identifica o envio: repetir com a mesma chave nunca duplica a mensagem.
  const enviar = useCallback(async (texto: string, chave: string = crypto.randomUUID(), extras?: Extras) => {
    setFalha(undefined);
    acontecer({ tipo: "enviar", chave, texto, hora: Date.now(), extras });
    const { anexo, direto } = extras ?? {};
    await pedir(anexo ? "anexo" : "mensagem", { id: chave, texto, direto, ...anexo }).catch((e: Error) => acontecer({ tipo: "envio-falhou", chave, erro: e.message }));
  }, []);

  // Quem começa a escrever ou falar já faz o motor abrir o Claude: a resposta sai antes.
  const preparado = useRef(0);
  const preparar = useCallback(() => {
    if (Date.now() - preparado.current < 60_000) return;
    preparado.current = Date.now();
    void pedir("preparar").catch(() => {});
  }, []);

  const tentar = useCallback((caminho: string, dados?: object) => {
    setFalha(undefined);
    return pedir(caminho, dados).catch((e: Error) => setFalha(e.message));
  }, []);

  return {
    conexao, conversa, falha, enviar, preparar,
    ativa: conversa.execucao ?? undefined,
    decidir: (id: string, aprovar: boolean, correcao?: string, marcados?: number[]) => tentar("decisao", { id, aprovar, correcao, marcados }),
    // Aqui o clique já é a aprovação: os botões dizem o que vai mudar.
    responderAviso: (id: string, acao: "lido" | "concluir" | "adiar", minutos?: number) => tentar("aviso", { id, acao, minutos }),
    openproject: (acao: "ligar" | "desligar") => tentar("openproject", { acao }),
    entrar: async (codigo: string, nome: string) => { await pedir("entrar", { codigo, nome }); setConexao("conectando"); setVez((v) => v + 1); },
    sair: () => tentar("sair"), // o motor fecha a conexão, e a tela volta para a entrada
    parar: () => tentar("parar"),
    repetir: (id: string) => tentar("repetir", { id }),
    novaConversa: () => tentar("nova"),
    abrirConversa: (id: string) => tentar("conversas/abrir", { id }),
    descartar: (chave: string) => acontecer({ tipo: "descartar", chave }),
  };
}

export type Cortana = ReturnType<typeof usarCortana>;

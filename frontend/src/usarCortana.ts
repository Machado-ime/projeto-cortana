// Liga a tela ao motor da Cortana, que roda neste computador e serve esta página.
// Os avisos chegam por uma conexão aberta (/motor/eventos); os pedidos vão por POST.
// A tela só usa o que esta função devolve.

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { avancar, conversaVazia, type Antiga, type Extras } from "./motor/conversa";

export type EstadoConexao = "conectando" | "conectada" | "reconectando" | "entrar";

const SILENCIO = 60_000; // o motor dá sinal a cada 25 s
const VALE = 10 * 60_000; // uma mensagem presa há mais tempo só vai se ele confirmar
/** O que ele escreveu e ainda não foi. Fica neste aparelho até ser enviado. */
export const RASCUNHO = "cortana-rascunho";

/** Em `cause`, o código da recusa, ou 0 se o pedido nem chegou ao motor. `prazo`: em rede ruim, um pedido pode ficar preso para sempre. */
export async function pedir<T = void>(caminho: string, dados: object = {}, prazo?: number): Promise<T> {
  const semResposta = () => new Error("A Cortana não respondeu. Ela pode estar reiniciando.", { cause: 0 });
  const resposta = await fetch(`/motor/${caminho}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados), signal: prazo ? AbortSignal.timeout(prazo) : null })
    .catch(() => { throw semResposta(); });
  if (resposta.status >= 502) throw semResposta(); // a rede privada respondeu no lugar dela
  const lida = await resposta.json().catch(() => ({})) as T & { erro?: string };
  if (!resposta.ok) throw new Error(lida.erro ?? "A Cortana recusou o pedido.", { cause: resposta.status });
  return lida;
}

export async function buscar<T>(caminho: string): Promise<T> {
  const resposta = await fetch(`/motor/${caminho}`).catch(() => { throw new Error("A Cortana não respondeu. Ela pode estar reiniciando."); });
  if (!resposta.ok) throw new Error((await resposta.json().catch(() => ({})) as { erro?: string }).erro ?? "A Cortana recusou o pedido.");
  return resposta.json();
}
export const buscarConversas = (busca: string) => buscar<Antiga[]>(`conversas?busca=${encodeURIComponent(busca)}`);

export function usarCortana() {
  const [conexao, setConexao] = useState<EstadoConexao>("conectando");
  const [conversa, acontecer] = useReducer(avancar, conversaVazia);
  const [falha, setFalha] = useState<string>();
  const [vez, setVez] = useState(0); // muda para ligar de novo depois de entrar
  const religar = useRef(() => {});
  const ouvido = useRef(0); // o último sinal do motor

  useEffect(() => {
    let linha: EventSource;
    let espera: ReturnType<typeof setTimeout>;
    let fechada = false;
    /** O navegador não diz por que desistiu: pergunta ao motor se é falta de autorização. */
    const desistiu = async () => {
      const r = await fetch("/motor/acesso").catch(() => undefined);
      if (fechada) return;
      if (r?.status === 401) { setConexao("entrar"); acontecer({ tipo: "sair" }); localStorage.removeItem(RASCUNHO); }
      else espera = setTimeout(ligar, 3_000);
    };
    const ligar = () => {
      clearTimeout(espera);
      linha?.close();
      ouvido.current = Date.now();
      linha = new EventSource("/motor/eventos?novas"); // a cada mudança, só as mensagens novas
      linha.addEventListener("vivo", () => { ouvido.current = Date.now(); });
      linha.addEventListener("estado", (e) => { ouvido.current = Date.now(); setConexao("conectada"); acontecer({ tipo: "estado", estado: JSON.parse(e.data) }); });
      linha.addEventListener("parcial", (e) => acontecer({ tipo: "parcial", execucao: JSON.parse(e.data) }));
      linha.onerror = () => {
        setConexao("reconectando");
        // O navegador tenta de novo sozinho, menos quando desiste de vez.
        if (linha.readyState === EventSource.CLOSED) void desistiu();
      };
    };
    ligar();
    // Rede móvel cai sem avisar, e o telefone congela a página: sem sinal, liga de novo.
    religar.current = () => { setConexao("reconectando"); ligar(); };
    const conferir = () => { if (document.visibilityState === "visible" && linha.readyState !== EventSource.CLOSED && Date.now() - ouvido.current > SILENCIO) religar.current(); };
    const voltou = () => religar.current();
    const vigia = setInterval(conferir, 10_000);
    document.addEventListener("visibilitychange", conferir);
    addEventListener("online", voltou);
    return () => { fechada = true; clearTimeout(espera); clearInterval(vigia); document.removeEventListener("visibilitychange", conferir); removeEventListener("online", voltou); linha.close(); };
  }, [vez]);

  /** Põe na fila. A mensagem sai quando há rede e ela não está respondendo outra coisa, uma de cada vez. */
  const enviar = useCallback((texto: string, chave: string = crypto.randomUUID(), extras?: Extras) => {
    setFalha(undefined);
    acontecer({ tipo: "enviar", chave, texto, hora: Date.now(), extras });
  }, []);
  const livre = conexao === "conectada" && !conversa.execucao && !conversa.pendentes.some((p) => !p.espera && !p.erro);
  const proxima = livre ? conversa.pendentes.find((p) => p.espera) : undefined;
  useEffect(() => {
    if (!proxima) return;
    const { chave, texto, hora, vezes, extras: { anexo, direto } = {} } = proxima;
    if (Date.now() - hora > VALE) return acontecer({ tipo: "envio-falhou", chave, erro: "Esperei 10 minutos e não consegui enviar. Ainda vale?" });
    const saida = setTimeout(() => {
      acontecer({ tipo: "saiu", chave });
      // A chave identifica o envio: repetir com a mesma chave nunca duplica a mensagem.
      pedir(anexo ? "anexo" : "mensagem", { id: chave, texto, direto, ...anexo }, anexo ? 180_000 : 20_000).then(() => {
        // Ela recebeu e avisa todas as telas. Se nada chegar aqui, esta conexão caiu em silêncio.
        const recebeu = Date.now();
        setTimeout(() => { if (ouvido.current < recebeu - 1_000) religar.current(); }, 4_000);
      }, (e: Error) => {
        acontecer({ tipo: "envio-falhou", chave, erro: e.message, espera: e.cause === 0 || e.cause === 409 }); // 409: outra tela perguntou antes
        if (e.cause === 0) religar.current();
      });
    }, Math.min(vezes ?? 0, 8) * 500);
    return () => clearTimeout(saida);
  }, [proxima]);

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

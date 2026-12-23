// Liga a tela ao motor da Cortana, que roda neste computador e serve esta página.
// Os avisos chegam por uma conexão aberta (/motor/eventos); os pedidos vão por POST.
// A tela só usa o que esta função devolve.

import { useCallback, useEffect, useReducer, useState } from "react";
import { avancar, conversaVazia, type Extras } from "./motor/conversa";

export type EstadoConexao = "conectando" | "conectada" | "reconectando";

async function pedir(caminho: string, dados: object = {}): Promise<void> {
  const resposta = await fetch(`/motor/${caminho}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados) })
    .catch(() => { throw new Error("A Cortana não respondeu. Ela pode estar reiniciando."); });
  if (resposta.ok) return;
  const { erro } = await resposta.json().catch(() => ({})) as { erro?: string };
  throw new Error(erro ?? "A Cortana recusou o pedido.");
}

export function usarCortana() {
  const [conexao, setConexao] = useState<EstadoConexao>("conectando");
  const [conversa, acontecer] = useReducer(avancar, conversaVazia);
  const [falha, setFalha] = useState<string>();

  useEffect(() => {
    let linha: EventSource;
    let espera: ReturnType<typeof setTimeout>;
    const ligar = () => {
      linha = new EventSource("/motor/eventos");
      linha.addEventListener("estado", (e) => { setConexao("conectada"); acontecer({ tipo: "estado", estado: JSON.parse(e.data) }); });
      linha.addEventListener("parcial", (e) => acontecer({ tipo: "parcial", execucao: JSON.parse(e.data) }));
      linha.onerror = () => {
        setConexao("reconectando");
        // O navegador tenta de novo sozinho, menos quando desiste de vez.
        if (linha.readyState === EventSource.CLOSED) espera = setTimeout(ligar, 3_000);
      };
    };
    ligar();
    return () => { clearTimeout(espera); linha.close(); };
  }, []);

  // A chave identifica o envio: repetir com a mesma chave nunca duplica a mensagem.
  const enviar = useCallback(async (texto: string, chave: string = crypto.randomUUID(), extras?: Extras) => {
    setFalha(undefined);
    acontecer({ tipo: "enviar", chave, texto, hora: Date.now(), extras });
    const { anexo, direto } = extras ?? {};
    await pedir(anexo ? "anexo" : "mensagem", { id: chave, texto, direto, ...anexo }).catch((e: Error) => acontecer({ tipo: "envio-falhou", chave, erro: e.message }));
  }, []);

  const tentar = useCallback((caminho: string, dados?: object) => {
    setFalha(undefined);
    return pedir(caminho, dados).catch((e: Error) => setFalha(e.message));
  }, []);

  return {
    conexao, conversa, falha, enviar,
    ativa: conversa.execucao ?? undefined,
    decidir: (id: string, aprovar: boolean) => tentar("decisao", { id, aprovar }),
    // Aqui o clique já é a aprovação: os botões dizem o que vai mudar.
    responderAviso: (id: string, acao: "lido" | "concluir" | "adiar", minutos?: number) => tentar("aviso", { id, acao, minutos }),
    openproject: (acao: "ligar" | "desligar") => tentar("openproject", { acao }),
    parar: () => tentar("parar"),
    novaConversa: () => tentar("nova"),
    descartar: (chave: string) => acontecer({ tipo: "descartar", chave }),
  };
}

export type Cortana = ReturnType<typeof usarCortana>;

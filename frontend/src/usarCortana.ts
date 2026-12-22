// Liga as três peças: conexão, conversa e tela.
// A tela só usa o que esta função devolve; ela não conhece o Gateway.

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { GATEWAY, SESSAO } from "./configuracao";
import { criarCofre, gavetaDoNavegador } from "./gateway/cofre";
import { Conexao, type EstadoConexao } from "./gateway/conexao";
import { avancar, conversaVazia, execucaoAtiva, type EventoChat, type RespostaHistorico } from "./gateway/conversa";

const PAGINA = 100;
const SILENCIO = 15_000; // tempo sem notícias até conferir se a resposta ainda está viva

export function usarCortana() {
  const [conexao, setConexao] = useState<EstadoConexao>({ tipo: "iniciando" });
  const [conversa, acontecer] = useReducer(avancar, conversaVazia);
  const [falha, setFalha] = useState<string>();
  const linha = useRef<Conexao>(undefined);
  const limite = useRef(PAGINA);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);

  const ativa = execucaoAtiva(conversa);
  const idAtivo = useRef<string>(undefined);
  idAtivo.current = ativa?.id;

  const carregar = useCallback(async (reconexao = false) => {
    const emCurso = idAtivo.current;
    try {
      const resposta = await linha.current!.pedir<RespostaHistorico>("chat.history", { sessionKey: SESSAO, limit: limite.current });
      acontecer({ tipo: "historico", resposta, reconexao, emCurso });
      setFalha(undefined);
    } catch {
      setFalha("Não consegui carregar a conversa.");
    }
  }, []);

  useEffect(() => {
    const atual = new Conexao({
      url: GATEWAY,
      cofre: criarCofre(gavetaDoNavegador(GATEWAY)),
      aoMudar: setConexao,
      // Primeiro assina os avisos, depois lê o histórico: assim nada se perde no meio.
      aoConectar: () => {
        atual.pedir("sessions.messages.subscribe", { key: SESSAO })
          .then(() => carregar(true))
          .catch(() => setFalha("Não consegui acompanhar a conversa."));
      },
      aoEvento: (evento) => {
        const dados = evento.payload as (EventoChat & { sessionKey?: string }) | undefined;
        if (dados?.sessionKey !== SESSAO) return;
        if (evento.event === "chat") acontecer({ tipo: "chat", evento: dados });
        // Algo foi gravado (daqui ou de outra tela): relê a fonte da verdade.
        if (evento.event === "session.message" || (evento.event === "chat" && ["final", "aborted", "error"].includes(dados.state))) {
          clearTimeout(espera.current);
          espera.current = setTimeout(() => void carregar(), 200);
        }
      },
    });
    linha.current = atual;
    atual.iniciar().catch(() => setConexao({ tipo: "bloqueada", motivo: "Este navegador não permitiu abrir o cofre de credenciais. Saia da janela anônima ou atualize o navegador." }));
    return () => {
      clearTimeout(espera.current);
      atual.parar();
    };
  }, [carregar]);

  // A chave identifica o envio: repetir com a mesma chave nunca duplica a mensagem.
  const enviar = useCallback(async (texto: string, chave: string = crypto.randomUUID()) => {
    acontecer({ tipo: "enviar", chave, texto, hora: Date.now() });
    try {
      await linha.current!.pedir("chat.send", { sessionKey: SESSAO, message: texto, idempotencyKey: chave });
    } catch (erro) {
      acontecer({ tipo: "envio-falhou", chave, erro: erro instanceof Error ? erro.message : "Falha no envio." });
    }
  }, []);

  // Resposta em silêncio: pergunta ao Gateway (não ao modelo) se ela continua.
  const conectada = conexao.tipo === "conectada";
  useEffect(() => {
    if (!conectada || !ativa) return;
    const alarme = setTimeout(() => void carregar(), SILENCIO);
    return () => clearTimeout(alarme);
  }, [conectada, ativa, conversa, carregar]);

  const parar = useCallback(async () => {
    if (!ativa) return;
    await linha.current!.pedir("chat.abort", { sessionKey: SESSAO, runId: ativa.id })
      .catch(() => setFalha("Não consegui interromper a resposta."));
  }, [ativa]);

  return {
    conexao, conversa, ativa, falha, enviar, parar,
    descartar: (chave: string) => acontecer({ tipo: "descartar", chave }),
    carregarAnteriores: () => { limite.current = Math.min(limite.current + PAGINA, 1000); return carregar(); },
    parear: (chave: string) => linha.current!.parear(chave),
    tentarDeNovo: () => linha.current!.tentarDeNovo(),
    esquecer: async () => { await linha.current!.esquecerDispositivo(); acontecer({ tipo: "limpar" }); },
  };
}

export type Cortana = ReturnType<typeof usarCortana>;

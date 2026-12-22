import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { execucoesVisiveis } from "../gateway/conversa";
import type { Cortana } from "../usarCortana";
import { Texto } from "./Texto";

const hora = (ms?: number) => ms ? new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

export function Conversa({ cortana, aoEditar }: { cortana: Cortana; aoEditar: (editando: boolean) => void }) {
  const { conversa, conexao, ativa, falha } = cortana;
  const [texto, setTexto] = useState("");
  const [aviso, setAviso] = useState<string>();
  const lista = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const noFim = useRef(true);
  const tamanho = useRef("");
  const conectada = conexao.tipo === "conectada";
  const execucoes = execucoesVisiveis(conversa);
  const podeEnviar = conectada && conversa.carregada && !ativa && texto.trim() !== "";

  useEffect(() => aoEditar(texto.trim() !== ""), [texto, aoEditar]);

  // Acompanha a resposta, a menos que você tenha rolado para ler algo acima.
  useLayoutEffect(() => {
    if (noFim.current && lista.current) lista.current.scrollTop = lista.current.scrollHeight;
  }, [conversa]);

  // Se a janela muda de tamanho, quem estava no fim continua no fim.
  useEffect(() => {
    const l = lista.current!;
    const medidor = new ResizeObserver(() => {
      tamanho.current = `${l.clientWidth}x${l.clientHeight}`;
      if (noFim.current) l.scrollTop = l.scrollHeight;
    });
    medidor.observe(l);
    return () => medidor.disconnect();
  }, []);

  // O campo cresce com o texto, até um limite.
  useLayoutEffect(() => {
    const c = campo.current!;
    c.rows = 1;
    c.rows = Math.min(6, Math.max(1, Math.floor(c.scrollHeight / 24)));
  }, [texto]);

  const enviar = () => {
    if (!podeEnviar) return;
    if (texto.trim().startsWith("/")) {
      setAviso("Comandos com / mudam a conversa no OpenClaw. Nesta fase, use-os no Control UI.");
      return;
    }
    noFim.current = true;
    void cortana.enviar(texto.trim());
    setTexto("");
  };

  const vazia = conversa.carregada && !conversa.historico.length && !conversa.pendentes.length && !execucoes.length;

  return (
    <section className="conversa" aria-label="Conversa com a Cortana">
      <div className="mensagens" ref={lista} role="log" aria-live="polite" tabIndex={0}
        onScroll={(e) => {
          const l = e.currentTarget;
          // Rolagem causada pela mudança de tamanho não é uma escolha sua.
          if (tamanho.current === `${l.clientWidth}x${l.clientHeight}`) noFim.current = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
        }}>
        {conversa.temMais && (
          <button type="button" className="discreto" onClick={() => { noFim.current = false; void cortana.carregarAnteriores(); }}>Ver mensagens anteriores</button>
        )}
        {!conversa.carregada && <p className="vazio">{conectada ? "Carregando a conversa" : "A conversa aparece aqui quando houver conexão."}</p>}
        {vazia && <p className="vazio">Nenhuma mensagem ainda. Escreva abaixo para começar.</p>}

        {conversa.historico.map((m) => (
          <article key={m.id} className={`mensagem ${m.autor}`}>
            <header>{m.autor === "voce" ? "Você" : m.autor === "cortana" ? "Cortana" : "Aviso do OpenClaw"}<time>{hora(m.hora)}</time></header>
            <Texto>{m.texto}</Texto>
          </article>
        ))}

        {conversa.pendentes.map((p) => (
          <article key={p.chave} className="mensagem voce">
            <header>Você<time>{p.erro ? "não enviada" : hora(p.hora)}</time></header>
            <Texto>{p.texto}</Texto>
            {p.erro && (
              <div className="alerta" role="alert">
                {p.erro}
                <div className="acoes">
                  <button type="button" className="discreto" disabled={!conectada} onClick={() => void cortana.enviar(p.texto, p.chave)}>Tentar de novo</button>
                  <button type="button" className="discreto" onClick={() => cortana.descartar(p.chave)}>Descartar</button>
                </div>
              </div>
            )}
          </article>
        ))}

        {execucoes.map((e) => (
          <article key={e.id} className={`mensagem ${e.situacao === "erro" ? "aviso" : "cortana"}`}>
            <header>{e.situacao === "erro" ? "Aviso do OpenClaw" : "Cortana"}{e.situacao === "cancelada" && <time>interrompida</time>}</header>
            {e.texto ? <Texto>{e.texto}</Texto> : e.situacao === "processando" && <p className="pensando">Processando</p>}
            {e.erro && <p>{e.erro}</p>}
          </article>
        ))}
      </div>

      {(falha || aviso) && <p className="alerta" role="alert">{falha ?? aviso}</p>}
      <div className="barra">
        <textarea ref={campo} rows={1} value={texto} maxLength={20_000} disabled={!conectada}
          aria-label="Mensagem para a Cortana" placeholder={conectada ? "Escreva para a Cortana" : "Sem conexão"}
          onChange={(e) => { setTexto(e.target.value); setAviso(undefined); }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!e.repeat) enviar(); }
          }} />
        {ativa
          ? <button type="button" className="parar" disabled={!conectada} onClick={() => void cortana.parar()}>Parar</button>
          : <button type="button" disabled={!podeEnviar} onClick={enviar}>Enviar</button>}
      </div>
    </section>
  );
}

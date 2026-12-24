import { useEffect, useRef, useState } from "react";
import type { Aviso } from "../motor/conversa";
import type { Cortana } from "../usarCortana";
import type { Notificacoes } from "../usarNotificacoes";

const hora = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Item({ aviso, cortana }: { aviso: Aviso; cortana: Cortana }) {
  const [enviando, setEnviando] = useState(false);
  const botao = (nome: string, ...resposta: [acao: "lido" | "concluir" | "adiar", minutos?: number]) => (
    <button type="button" className="discreto" disabled={enviando || cortana.conexao !== "conectada"}
      onClick={() => { setEnviando(true); void cortana.responderAviso(aviso.id, ...resposta).finally(() => setEnviando(false)); }}>{nome}</button>
  );
  return (
    <li>
      <p>{aviso.texto}</p>
      <time>{hora(aviso.hora)}</time>
      <div className="acoes">
        {aviso.tipo === "tarefa" && <>{botao("Concluir", "concluir")}{botao("Adiar 10 min", "adiar", 10)}{botao("Adiar 1 hora", "adiar", 60)}</>}
        {aviso.tipo === "vencimento" && botao("Já resolvi", "concluir")}
        {botao("Dispensar", "lido")}
      </div>
    </li>
  );
}

/** Os avisos ainda sem resposta. Dispensar só tira daqui: a tarefa continua na lista. */
export function Sino({ cortana, notificacoes, aberto, setAberto }: { cortana: Cortana; notificacoes: Notificacoes; aberto: boolean; setAberto: (sim: boolean) => void }) {
  const sino = useRef<HTMLButtonElement>(null);
  const { avisos } = cortana.conversa;
  const n = avisos.length;

  // Aparece na aba do navegador, para ser visto mesmo com outra aba aberta.
  useEffect(() => { document.title = n ? `(${n}) Cortana` : "Cortana"; }, [n]);

  // Na página toda: o botão clicado some junto com o aviso e leva o foco com ele.
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { setAberto(false); sino.current?.focus(); } };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [aberto, setAberto]);

  return (
    <div className="sino">
      <button ref={sino} type="button" className={n ? "discreto com-avisos" : "discreto"} aria-expanded={aberto} aria-label={n ? `Avisos: ${n} sem resposta` : "Avisos: nenhum"} onClick={() => setAberto(!aberto)}>
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 13.500h12c-1.300-1.300-1.700-2.700-1.700-6a4.300 4.300 0 0 0-8.600 0c0 3.300-.4 4.700-1.700 6zM7.300 15.500a1.800 1.800 0 0 0 3.400 0" /></svg>
        {n > 0 && <span>{n}</span>}
      </button>
      {aberto && (
        <section className="avisos" aria-label="Avisos">
          <header><h2>Avisos</h2><button type="button" className="discreto" onClick={() => { setAberto(false); sino.current?.focus(); }}>Fechar</button></header>
          {n ? <ul>{avisos.toReversed().map((a) => <Item key={a.id} aviso={a} cortana={cortana} />)}</ul> : <p className="nenhum">Nenhum aviso sem resposta.</p>}
          {cortana.falha && <p className="alerta" role="alert">{cortana.falha}</p>}
          {notificacoes.estado === "bloqueadas" && <p className="fora-da-tela">O navegador está bloqueando as notificações do Windows. Para liberar, clique no ícone ao lado do endereço.</p>}
          {(notificacoes.estado === "ligadas" || notificacoes.estado === "desligadas") && (
            <p className="fora-da-tela">
              <button type="button" className="discreto" aria-pressed={notificacoes.estado === "ligadas"} onClick={() => void notificacoes.alternar()}>
                {notificacoes.estado === "ligadas" ? "Notificações do Windows ligadas" : "Ligar notificações do Windows"}</button>
              <small>Avisam quando você está em outra janela, com esta aba aberta.</small>
            </p>
          )}
        </section>
      )}
    </div>
  );
}

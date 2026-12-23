import { useState, type FormEvent } from "react";
import type { Pedido } from "../motor/conversa";

type Decidir = (aprovar: boolean, correcao?: string) => Promise<void>;

/** Mostra exatamente o que vai ser gravado. Nada muda sem o clique em Aprovar. */
export function Aprovacao({ pedido, ligada, aoDecidir }: { pedido: Pedido; ligada: boolean; aoDecidir: Decidir }) {
  const [enviando, setEnviando] = useState(false);
  const [correcao, setCorrecao] = useState<string>(); // o campo aberto, com o que já foi escrito
  const parado = !ligada || enviando;
  const decidir: Decidir = (...d) => { setEnviando(true); return aoDecidir(...d).finally(() => setEnviando(false)); };
  const enviar = (e: FormEvent) => { e.preventDefault(); if (correcao?.trim() && !parado) void decidir(false, correcao.trim()); };
  const ate = new Date(pedido.expira).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return (
    <section className={pedido.atencao ? "aprovacao cuidado" : "aprovacao"} role="alertdialog" aria-label={`Aprovação: ${pedido.titulo}`}>
      <h2>{pedido.titulo}</h2>
      {pedido.atencao && <p className="cuidado-com">{pedido.atencao}</p>}
      <p className="detalhe-do-pedido" tabIndex={0}>{pedido.detalhe}</p>
      {correcao === undefined ? (
        <div className="acoes">
          <button type="button" className="discreto aprovar" disabled={parado} onClick={() => void decidir(true)}>Aprovar</button>
          <button type="button" className="discreto" disabled={parado} onClick={() => setCorrecao("")}>Corrigir</button>
          <button type="button" className="discreto" disabled={parado} onClick={() => void decidir(false)}>Negar</button>
          <small>Vale até {ate}</small>
        </div>
      ) : (
        <form className="correcao" onSubmit={enviar} onKeyDown={(e) => { if (e.key === "Escape") setCorrecao(undefined); }}>
          <input autoFocus value={correcao} maxLength={500} aria-label="O que mudar neste pedido" placeholder="Por exemplo: é para sexta" onChange={(e) => setCorrecao(e.target.value)} />
          <div className="acoes">
            <button type="submit" className="discreto aprovar" disabled={parado || !correcao.trim()}>Pedir de novo</button>
            <button type="button" className="discreto" onClick={() => setCorrecao(undefined)}>Voltar</button>
            <small>Nada é gravado agora</small>
          </div>
        </form>
      )}
    </section>
  );
}

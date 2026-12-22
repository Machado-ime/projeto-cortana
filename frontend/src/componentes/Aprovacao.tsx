import { useState } from "react";
import type { Pedido } from "../motor/conversa";

/** Mostra exatamente o que vai ser gravado. Nada muda sem o clique em Aprovar. */
export function Aprovacao({ pedido, ligada, aoDecidir }: { pedido: Pedido; ligada: boolean; aoDecidir: (aprovar: boolean) => Promise<void> }) {
  const [enviando, setEnviando] = useState(false);
  const decidir = (aprovar: boolean) => { setEnviando(true); void aoDecidir(aprovar).finally(() => setEnviando(false)); };
  const ate = new Date(pedido.expira).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return (
    <section className="aprovacao" role="alertdialog" aria-label={`Aprovação: ${pedido.titulo}`}>
      <h2>{pedido.titulo}</h2>
      <p className="detalhe-do-pedido" tabIndex={0}>{pedido.detalhe}</p>
      <div className="acoes">
        <button type="button" className="discreto aprovar" disabled={!ligada || enviando} onClick={() => decidir(true)}>Aprovar</button>
        <button type="button" className="discreto" disabled={!ligada || enviando} onClick={() => decidir(false)}>Negar</button>
        <small>Vale até {ate}</small>
      </div>
    </section>
  );
}

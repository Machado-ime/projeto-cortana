import { useState, type FormEvent } from "react";
import { semNumero, type Pedido } from "../motor/conversa";

type Decidir = (aprovar: boolean, correcao?: string, marcados?: number[]) => Promise<void>;

/** Mostra exatamente o que vai ser gravado. Nada muda sem o clique em Aprovar. */
export function Aprovacao({ pedido, ligada, aoDecidir }: { pedido: Pedido; ligada: boolean; aoDecidir: Decidir }) {
  const [enviando, setEnviando] = useState(false);
  const [correcao, setCorrecao] = useState<string>(); // o campo aberto, com o que já foi escrito
  const [fora, setFora] = useState<number[]>([]); // as mudanças que ele desmarcou
  const { itens } = pedido, marcados = itens?.map((_, n) => n).filter((n) => !fora.includes(n));
  const parado = !ligada || enviando;
  const decidir = (aprovar: boolean, texto?: string) => { setEnviando(true); return aoDecidir(aprovar, texto, marcados).finally(() => setEnviando(false)); };
  const enviar = (e: FormEvent) => { e.preventDefault(); if (correcao?.trim() && !parado) void decidir(false, correcao.trim()); };
  const ate = new Date(pedido.expira).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return (
    <section className={pedido.atencao ? "aprovacao cuidado" : "aprovacao"} role="alertdialog" aria-label={`Aprovação: ${pedido.titulo}`}>
      <h2>{pedido.titulo}</h2>
      {pedido.atencao && <p className="cuidado-com">{pedido.atencao}</p>}
      {itens ? (
        <ul className="itens-do-pedido">
          {itens.map((texto, n) => {
            const [nome, ...detalhes] = semNumero(texto).split("\n");
            return (
              <li key={n}><label>
                <input type="checkbox" checked={!fora.includes(n)} disabled={enviando} onChange={() => setFora((f) => (f.includes(n) ? f.filter((x) => x !== n) : [...f, n]))} />
                <span>{nome}{detalhes.length > 0 && <small>{detalhes.join("\n")}</small>}</span>
              </label></li>
            );
          })}
        </ul>
      ) : <p className="detalhe-do-pedido" tabIndex={0}>{semNumero(pedido.detalhe)}</p>}
      {correcao === undefined ? (
        <div className="acoes">
          <button type="button" className="discreto aprovar" disabled={parado || marcados?.length === 0} onClick={() => void decidir(true)}>
            {!marcados ? "Aprovar" : fora.length ? `Aprovar ${marcados.length} de ${itens!.length}` : `Aprovar as ${itens!.length}`}
          </button>
          <button type="button" className="discreto" disabled={parado} onClick={() => setCorrecao("")}>Corrigir</button>
          <button type="button" className="discreto" disabled={parado} onClick={() => void decidir(false)}>{itens ? "Negar todas" : "Negar"}</button>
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

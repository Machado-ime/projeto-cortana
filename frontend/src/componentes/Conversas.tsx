import { useEffect, useState } from "react";
import type { Antiga } from "../motor/conversa";
import { buscarConversas, pedir, type Cortana } from "../usarCortana";

const quando = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** As conversas guardadas neste computador: procurar, voltar a uma e apagar. */
export function ConversasAnteriores({ cortana, aoAbrir }: { cortana: Cortana; aoAbrir: () => void }) {
  const [lista, setLista] = useState<Antiga[]>();
  const [busca, setBusca] = useState("");
  const [apagando, setApagando] = useState<string>();
  const [falha, setFalha] = useState<string>();
  const [leitura, setLeitura] = useState(0); // muda para ler de novo
  const livre = cortana.conexao === "conectada" && !cortana.ativa;

  useEffect(() => {
    let vale = true; // a resposta de uma busca velha não troca a da nova
    const espera = setTimeout(() => {
      buscarConversas(busca).then((l) => { if (vale) setLista(l); }, (e: Error) => { if (vale) setFalha(e.message); });
    }, busca ? 250 : 0);
    return () => { vale = false; clearTimeout(espera); };
  }, [busca, leitura]);

  const apagar = (id: string) => {
    setFalha(undefined);
    setApagando(undefined);
    void pedir("conversas/apagar", { id }).catch((e: Error) => setFalha(e.message)).finally(() => setLeitura((n) => n + 1));
  };
  if (!lista) return falha ? <p role="alert">{falha}</p> : null;
  return (
    <div className="guardados">
      <h3>Conversas anteriores</h3>
      {(lista.length > 0 || busca) && <input type="search" value={busca} placeholder="Procurar" aria-label="Procurar nas conversas anteriores" onChange={(e) => setBusca(e.target.value)} />}
      {!lista.length && <p>{busca ? "Nenhuma conversa com esse texto." : "Nenhuma ainda. Quando você começa uma nova, a atual vem para cá."}</p>}
      <ul>{lista.map((c) => (
        <li key={c.id}>
          <span>{c.titulo}<small>{c.trecho ? `${quando(c.fim)}: ${c.trecho}` : `${quando(c.fim)}, ${c.quantas} ${c.quantas === 1 ? "mensagem" : "mensagens"}`}</small></span>
          <span className="acoes">
            {apagando === c.id
              ? <><button type="button" className="discreto" onClick={() => apagar(c.id)}>Sim, apagar</button><button type="button" className="discreto" onClick={() => setApagando(undefined)}>Cancelar</button></>
              : <><button type="button" className="discreto" disabled={!livre} onClick={() => { void cortana.abrirConversa(c.id); aoAbrir(); }}>Abrir</button><button type="button" className="discreto" onClick={() => setApagando(c.id)}>Apagar</button></>}
          </span>
        </li>
      ))}</ul>
      {falha && <p role="alert">{falha}</p>}
    </div>
  );
}

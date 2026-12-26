// A NUTRIÇÃO NO CENTRO DA TELA. A página é a do próprio programa (meal-planner/frontend), que o motor entrega
// neste mesmo endereço (motor/nutricao.ts). Aqui ficam o nome, o estado da Cortana e o botão de fechar.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { NUTRICAO } from "../configuracao";
import type { Cortana } from "../usarCortana";

export function Nutricao({ cortana, esfera, estado, aoFechar }: { cortana: Cortana; esfera: ReactNode; estado: ReactNode; aoFechar: () => void }) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const [vez, setVez] = useState(0); // muda para tentar de novo
  const [situacao, setSituacao] = useState<"abrindo" | "aberta" | "falhou">("abrindo");
  // Depois de cada resposta, a página lê os dados de novo: a Cortana pode ter anotado o que ele comeu.
  const resposta = cortana.conversa.mensagens.findLast((m) => m.de === "cortana")?.id;
  useEffect(() => { quadro.current?.contentWindow?.postMessage("mudou", location.origin); }, [resposta]);
  const carregou = () => {
    const pagina = quadro.current?.contentDocument;
    if (!pagina?.getElementById("tela")) return setSituacao("falhou"); // uma página de erro também "carrega"
    // Um toque lá dentro vale como um toque aqui: é o que devolve o som à escuta depois de recarregar a página.
    for (const gesto of ["pointerdown", "keydown"]) pagina.addEventListener(gesto, () => document.dispatchEvent(new Event("pointerdown")), true);
    setSituacao("aberta");
  };
  return (
    <section className="nutricao" aria-label="Nutrição">
      <header>
        {esfera}
        <div><h2>Nutrição</h2><div className="estado">{estado}</div></div>
        <button type="button" className="discreto" onClick={aoFechar}>Fechar</button>
      </header>
      {cortana.conversa.pedidos.length > 0 && <p className="espera">Há um pedido esperando a sua aprovação na conversa. <button type="button" className="discreto" onClick={aoFechar}>Ver</button></p>}
      {situacao === "falhou"
        ? <p className="alerta" role="alert">A Nutrição não respondeu. Ela liga junto com o computador e pode estar reiniciando. <button type="button" className="discreto" onClick={() => { setSituacao("abrindo"); setVez(vez + 1); }}>Tentar de novo</button></p>
        : <iframe key={vez} ref={quadro} title="Nutrição" src={NUTRICAO} className={situacao} onLoad={carregou} />}
    </section>
  );
}

// A NUTRIÇÃO NO CENTRO DA TELA. A página é a do próprio programa (meal-planner/frontend), que o motor entrega
// neste mesmo endereço (motor/nutricao.ts). Aqui ficam o nome, o estado da Cortana e o botão de fechar.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { NUTRICAO } from "../configuracao";
import type { Exames as DadosDosExames } from "../motor/exames";
import { buscar, type Cortana } from "../usarCortana";
import { usarVoz } from "../voz/usarVoz";
import { Exames } from "./Exames";

/** aoDitar: o microfone está com a Nutrição, e a escuta do nome precisa esperar. */
export function Nutricao({ cortana, esfera, estado, aoFechar, aoDitar }: { cortana: Cortana; esfera: ReactNode; estado: ReactNode; aoFechar: () => void; aoDitar: (sim: boolean) => void }) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const [vez, setVez] = useState(0); // muda para tentar de novo
  const [situacao, setSituacao] = useState<"abrindo" | "aberta" | "falhou">("abrindo");
  const [exames, setExames] = useState<DadosDosExames | null>();
  const [falha, setFalha] = useState<string>();
  const [abas, setAbas] = useState<number>(); // na aba Medidas, a página só mostra as abas: esta é a altura delas
  const nasMedidas = abas !== undefined, temMedidas = !!exames || !!falha, conectada = cortana.conexao === "conectada";
  const ler = useCallback(() => void buscar<DadosDosExames | null>("exames").then((x) => { setExames(x); setFalha(undefined); }, (e: Error) => setFalha(e.message)), []);
  useEffect(() => { if (conectada) ler(); }, [conectada, nasMedidas, ler]);
  useEffect(() => { if (temMedidas && situacao === "aberta") quadro.current?.contentWindow?.postMessage({ medidas: true }, location.origin); }, [temMedidas, situacao]);
  // Depois de cada resposta, a página lê os dados de novo: a Cortana pode ter anotado o que ele comeu.
  const resposta = cortana.conversa.mensagens.findLast((m) => m.de === "cortana")?.id;
  useEffect(() => { quadro.current?.contentWindow?.postMessage("mudou", location.origin); }, [resposta]);
  // Ditar o que comeu: a página pede, e a gravação e a transcrição são as mesmas da conversa. O texto volta para a página.
  const dizer = (d: object) => quadro.current?.contentWindow?.postMessage(d, location.origin);
  const voz = usarVoz((ditado) => dizer({ ditado }));
  const ditando = !["inativo", "erro"].includes(voz.estado.tipo);
  const contar = () => dizer({ estado: voz.estado.tipo, ...(voz.estado.tipo === "erro" && { motivo: voz.estado.motivo }) });
  useEffect(contar, [voz.estado]);
  useEffect(() => { aoDitar(ditando); return () => aoDitar(false); }, [ditando, aoDitar]);
  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== quadro.current?.contentWindow) return;
      const { voz: pedido, aba, altura } = (e.data ?? {}) as { voz?: string; aba?: string; altura?: number };
      if (aba) setAbas(aba === "medidas" ? altura : undefined);
      if (pedido === "iniciar") { voz.cancelar(); void voz.iniciar(); }
      if (pedido === "terminar") void voz.terminar();
      if (pedido === "cancelar") voz.cancelar();
      if (pedido === "estado") contar();
    };
    addEventListener("message", ouvir);
    return () => removeEventListener("message", ouvir);
  });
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
        ? <p className="alerta" role="alert">A Nutrição não respondeu. Ela liga junto com o computador e pode estar reiniciando. <button type="button" className="discreto" onClick={() => { setSituacao("abrindo"); setAbas(undefined); setVez(vez + 1); }}>Tentar de novo</button></p>
        : <iframe key={vez} ref={quadro} title="Nutrição" src={NUTRICAO} className={situacao} style={nasMedidas ? { flex: "none", height: abas } : undefined} onLoad={carregou} />}
      {nasMedidas && falha && <p className="alerta" role="alert">{falha} <button type="button" className="discreto" onClick={ler}>Tentar de novo</button></p>}
      {nasMedidas && !falha && exames && <div className="corpo" tabIndex={0} role="region" aria-label="Medidas"><Exames exames={exames} /></div>}
    </section>
  );
}

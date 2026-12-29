// As mensagens na tela: os dias, o que está a caminho, a resposta que chega e a rolagem.

import { Fragment, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { nomeDaAtividade, paraRepetir, tituloDoDia, type Pendente } from "../motor/conversa";
import type { Cortana } from "../usarCortana";
import { ACaminho, Mensagem } from "./Mensagem";
import { Texto } from "./Texto";

const SEGUIDAS = 5 * 60_000; // duas mensagens dela neste intervalo são uma conversa só

type Props = {
  cortana: Cortana;
  /** Quem está no fim acompanha o que chega; quem rolou para ler algo acima, não. */
  noFim: RefObject<boolean>;
  aoOuvir?: (id: string) => void;
  aoCorrigir: (texto: string) => void;
  aoPerguntar: (pergunta: string) => void;
  aoRepetir: (id: string) => void;
  aoTentar: (p: Pendente) => void;
  aoEditar: (p: Pendente) => void;
};

export function Historico({ cortana, noFim, aoOuvir, aoCorrigir, aoPerguntar, aoRepetir, aoTentar, aoEditar }: Props) {
  const { conversa, conexao, ativa } = cortana, { mensagens, pendentes } = conversa;
  const lista = useRef<HTMLDivElement>(null);
  const posto = useRef(0); // onde o código deixou a rolagem: o que passar daí foi ele que mexeu
  const solta = useRef<string>(undefined); // a pergunta em que ele mexeu na rolagem: só o fim ainda segura a tela
  const [longe, setLonge] = useState(false);
  const conectada = conexao === "conectada";
  const minha = mensagens.findLast((m) => m.de === "voce")?.id;

  const falta = () => { const l = lista.current!; return l.scrollHeight - l.scrollTop - l.clientHeight; };
  /** Mostra o que chega. A resposta que não cabe na tela para no começo dela, para ser lida dali. */
  const acompanhar = useRef(() => {});
  acompanhar.current = () => {
    const l = lista.current!;
    if (!l.clientHeight) return; // recolhida: acompanha quando reabrir
    if (noFim.current) {
      l.scrollTop = l.scrollHeight;
      const ultima = l.querySelector(":scope > article:last-of-type");
      const acima = solta.current !== minha && ultima?.classList.contains("cortana") ? l.getBoundingClientRect().top + 12 - ultima.getBoundingClientRect().top : 0;
      if (acima > 0) { l.scrollTop -= acima; noFim.current = !!ativa; } // terminou: um aviso novo não a tira do lugar
      posto.current = l.scrollTop;
    }
    setLonge(falta() > 80);
  };
  useLayoutEffect(() => acompanhar.current(), [conversa]);
  useLayoutEffect(() => {
    const medidor = new ResizeObserver(() => acompanhar.current());
    medidor.observe(lista.current!);
    return () => medidor.disconnect();
  }, []);
  const rolou = () => {
    setLonge(falta() > 80);
    if (lista.current!.scrollTop === posto.current) return;
    solta.current = minha;
    noFim.current = falta() < 60;
  };

  const hoje = new Date().toDateString();
  // Só a última resposta oferece perguntar de novo: nas antigas, a pergunta já passou.
  const ultima = ativa || pendentes.length || !conectada ? undefined : mensagens.findLast((m) => m.de !== "aviso")?.id;
  const historico = useMemo(() => mensagens.map((m, i) => {
    const antes = mensagens[i - 1], dia = new Date(m.hora).toDateString(), outroDia = !antes || new Date(antes.hora).toDateString() !== dia;
    return (
      <Fragment key={m.id}>
        {outroDia && <p className="separa"><span>{tituloDoDia(m.hora, new Date(hoje))}</span></p>}
        <Mensagem m={m} junta={!outroDia && m.de === "cortana" && antes.de === "cortana" && !m.direto && m.hora - antes.hora < SEGUIDAS}
          aoOuvir={aoOuvir} aoCorrigir={m.id === minha ? aoCorrigir : undefined} aoPerguntar={m.id === ultima ? aoPerguntar : undefined} />
      </Fragment>
    );
  }), [mensagens, hoje, minha, ultima, aoOuvir, aoCorrigir, aoPerguntar]);

  const falhou = ativa || pendentes.length ? undefined : paraRepetir(mensagens);
  const aCaminho = (p: Pendente) => (
    <ACaminho key={p.chave} p={p} nota={!p.espera ? "" : ativa ? "Vai assim que eu terminar." : !conectada || p.vezes ? "Vai assim que a conexão voltar." : ""}
      aoTentar={() => aoTentar(p)} aoEditar={() => aoEditar(p)} aoDescartar={() => cortana.descartar(p.chave)} />
  );
  return (
    <div className="historico">
      <div className="mensagens" ref={lista} role="log" aria-live="polite" tabIndex={0} onScroll={rolou}>
        {!conversa.carregada && !pendentes.length && <p className="vazio">{conectada ? "Carregando a conversa" : "A conversa aparece aqui quando houver conexão."}</p>}
        {conversa.carregada && !mensagens.length && !pendentes.length && !ativa && <p className="vazio">Escreva, fale ou escolha uma sugestão abaixo.</p>}
        {historico}
        {falhou && <button type="button" className="discreto repetir" disabled={!conectada} onClick={() => aoRepetir(falhou)}>Tentar de novo</button>}
        {pendentes.filter((p) => !ativa || !p.espera).map(aCaminho)}
        {ativa && (
          <article key={ativa.id} className="mensagem cortana">
            <header>Cortana</header>
            {ativa.texto && <Texto>{ativa.texto}</Texto>}
            {(!ativa.texto || ativa.atividade) && <p className="pensando">{conversa.pedidos.length ? "Aguardando sua aprovação" : nomeDaAtividade(ativa.atividade)}</p>}
          </article>
        )}
        {ativa && pendentes.filter((p) => p.espera).map(aCaminho)}
      </div>
      {longe && (
        <button type="button" className="descer" aria-label="Ir para o fim da conversa" title="Ir para o fim" onClick={() => { lista.current!.scrollTop = lista.current!.scrollHeight; }}>
          <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M9 3.500v11M4.500 10L9 14.500l4.500-4.500" /></svg>
        </button>
      )}
    </div>
  );
}

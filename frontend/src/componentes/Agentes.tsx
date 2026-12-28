// OS AGENTES NO CENTRO DA TELA: um grafo com as funções da Cortana, quem faz cada uma e com que cérebro.
// Lê do motor (motor/agentes.ts), que confere a situação na hora. Só mostra: nada muda daqui.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { acesos, acesosDoTipo, cerebrosDa, curva, desenhar, fios, funcoesDe, NOME_DO_TIPO, tipoDa, type Mapa, type Situacao, type Tipo } from "../motor/agentes";
import { buscar, type Cortana } from "../usarCortana";

function usarMapa({ conexao, conversa }: Cortana) {
  const [mapa, setMapa] = useState<Mapa>();
  const [falha, setFalha] = useState<string>();
  const ler = useCallback(() => void buscar<Mapa>("agentes").then((m) => { setMapa(m); setFalha(undefined); }, (e: Error) => setFalha(e.message)), []);
  useEffect(() => {
    if (conexao !== "conectada") return;
    ler();
    const relogio = setInterval(() => { if (!document.hidden) ler(); }, 60_000);
    return () => clearInterval(relogio);
  }, [conexao, ler, conversa.openproject]);
  return { mapa, falha, ler };
}

const TIPOS: Tipo[] = ["agente", "voz", "codigo"];
const PALAVRA: Record<Situacao, string> = { ativo: "", aviso: "Atenção: ", parado: "Parado: " };
const lista = (nomes: string[]) => nomes.join(", ").replace(/, ([^,]*)$/, " e $1");

/** O que se sabe do item escolhido, em poucas linhas. */
function Detalhe({ mapa, id }: { mapa: Mapa; id: string }) {
  const nome = (x: string) => [...mapa.executores, ...mapa.cerebros].find((n) => n.id === x)?.nome ?? x;
  const f = funcoesDe(mapa).find((x) => x.id === id), e = mapa.executores.find((x) => x.id === id), c = mapa.cerebros.find((x) => x.id === id), no = f ?? e ?? c;
  if (!no) return null;
  const cerebros = f ? cerebrosDa(mapa, f) : e?.cerebros ?? [], donos = c ? mapa.executores.filter((x) => x.cerebros.includes(id)) : [];
  const partes: [string, string][] = [
    ...(f ? [["Quem faz", lista(f.quem.map(nome))] as [string, string]] : []),
    ...(c ? [["Cérebro de", donos.length ? lista(donos.map((d) => d.nome)) : "ninguém"] as [string, string], ["Onde roda", c.onde === "nuvem" ? "na nuvem" : "neste computador"] as [string, string]]
      : [["Cérebro", cerebros.length ? lista(cerebros.map(nome)) : "nenhum, é código"] as [string, string]]),
    ...(f?.pede ? [["Quem pede", "a Cortana, pela conversa"] as [string, string]] : []),
    ...(f?.aprova ? [["Mudanças", "na conversa, esperam o seu Aprovar"] as [string, string]] : []),
    ...(e ? [["Participa de", `${funcoesDe(mapa).filter((x) => x.quem.includes(id)).length} funções`.replace(/^1 funções/, "1 função")] as [string, string]] : []),
  ];
  return (
    <>
      <h3>{no.nome} <small>{f ? "Função" : e ? NOME_DO_TIPO[e.tipo] : "Cérebro"}</small></h3>
      <p>{no.faz}</p>
      <p className="partes">{partes.map(([a, b]) => <span key={a}><small>{a}:</small> {b}</span>)}</p>
      <p className={no.situacao === "ativo" ? "fraco" : "alerta"}>{PALAVRA[no.situacao]}{no.como}</p>
    </>
  );
}

export function Agentes({ cortana, esfera, estado, aoFechar }: { cortana: Cortana; esfera: ReactNode; estado: ReactNode; aoFechar: () => void }) {
  const { mapa, falha, ler } = usarMapa(cortana);
  const [escolhido, setEscolhido] = useState<string>();
  const [tipo, setTipo] = useState<Tipo>();
  const [passando, setPassando] = useState<string>(); // o mouse em cima mostra as ligações sem escolher
  const quadro = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState({ largura: 0, altura: 0 });
  const pronto = !!mapa;
  useLayoutEffect(() => {
    const q = quadro.current;
    if (!q) return;
    const medir = () => setMedida({ largura: q.clientWidth, altura: q.clientHeight });
    const olho = new ResizeObserver(medir);
    olho.observe(q);
    medir();
    return () => olho.disconnect();
  }, [pronto]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { setEscolhido(undefined); setTipo(undefined); } };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);
  const d = useMemo(() => (mapa && medida.largura ? desenhar(mapa, medida.largura, medida.altura - 4, matchMedia("(pointer: coarse)").matches ? 38 : 22) : undefined), [mapa, medida]);
  const ligacoes = useMemo(() => (mapa ? fios(mapa) : []), [mapa]);
  const foco = passando ?? escolhido;
  const luz = useMemo(() => (!mapa ? undefined : foco ? acesos(mapa, foco) : tipo ? acesosDoTipo(mapa, tipo) : undefined), [mapa, foco, tipo]);
  const apagado = (id: string) => (luz && !luz.has(id) ? " apagado" : "");
  const no = (id: string, classe: string, conteudo: ReactNode, rotulo: string) => {
    const l = d?.lugares.get(id);
    if (!l) return null;
    const estilo: CSSProperties = { left: l.x, top: l.y - l.altura / 2, width: l.largura, height: l.altura };
    return (
      <button key={id} type="button" className={`no ${classe}${apagado(id)}`} style={estilo} aria-pressed={escolhido === id} aria-label={rotulo}
        onPointerEnter={(e) => { if (e.pointerType === "mouse") setPassando(id); }} onPointerLeave={() => setPassando(undefined)}
        onClick={() => { setTipo(undefined); setEscolhido(escolhido === id ? undefined : id); }}>{conteudo}</button>
    );
  };
  const nomeDo = (id: string) => mapa?.cerebros.find((c) => c.id === id)?.nome ?? id;
  const quantas = (t: Tipo) => (mapa ? funcoesDe(mapa).filter((f) => tipoDa(mapa, f) === t).length : 0);
  const agentes = mapa?.executores.filter((e) => e.tipo === "agente") ?? [], parados = agentes.filter((e) => e.situacao === "parado").length;
  const noGrafo = d && !d.estreito;
  const filtros = mapa && (
    <div className="filtros" role="group" aria-label="Destacar no grafo">
      {TIPOS.map((t) => (
        <button key={t} type="button" className={`discreto t-${t}`} aria-pressed={tipo === t} onClick={() => { setEscolhido(undefined); setTipo(tipo === t ? undefined : t); }}>
          <i aria-hidden="true" />{t === "agente" ? "Agentes" : t === "voz" ? "Voz" : "Código, sem IA"} <small>{quantas(t)}</small>
        </button>
      ))}
    </div>
  );
  return (
    <section className="agentes" aria-label="Agentes">
      <header>
        {!noGrafo && esfera}
        <div><h2>Agentes</h2><div className="estado">{estado}</div></div>
        {noGrafo && filtros}
        <button type="button" className="discreto" onClick={aoFechar}>Fechar</button>
      </header>
      {cortana.conversa.pedidos.length > 0 && <p className="espera">Há um pedido esperando a sua aprovação na conversa. <button type="button" className="discreto" onClick={aoFechar}>Ver</button></p>}
      {falha && <p className="alerta" role="alert">{falha} <button type="button" className="discreto" onClick={ler}>Tentar de novo</button></p>}
      {!mapa && !falha && <p role="status">Montando o grafo.</p>}
      {mapa && (
        <>
          {!noGrafo && filtros}
          <div className="quadro" ref={quadro} tabIndex={0} aria-label="Grafo">
            {d && (
              <div className={d.estreito ? "grafo estreito" : "grafo"} style={{ height: d.altura }}>
                <svg width={d.largura} height={d.altura} aria-hidden="true">
                  {ligacoes.map((f) => {
                    const a = d.lugares.get(f.de), b = d.lugares.get(f.para);
                    if (!a || !b || (d.estreito && mapa.cerebros.some((c) => c.id === f.de))) return null;
                    return <path key={`${f.de}-${f.para}`} d={curva(a, b, d.altura)} className={`t-${f.tipo}${f.parado ? " parado" : ""}${luz ? (luz.has(f.de) && luz.has(f.para) && (!foco || f.de === foco || f.para === foco || !mapa.executores.some((e) => e.id === foco)) ? " aceso" : " apagado") : ""}`} />;
                  })}
                </svg>
                {d.titulos.map((t) => <h3 key={t.id} className={t.lado} style={{ left: t.x, top: t.y, width: t.largura }}>{t.nome}</h3>)}
                {mapa.executores.map((e) => no(e.id, `quem t-${e.tipo} ${e.situacao}${e.id === "cortana" && noGrafo ? " bola" : ""}`,
                  <>{e.id === "cortana" && noGrafo && esfera}<span>{e.nome}{(d.estreito || e.situacao === "parado") && <small>{d.estreito ? (e.tipo === "voz" ? `${e.cerebros.length} modelos locais` : e.cerebros.map(nomeDo).join(", ") || "sem IA") + (e.situacao === "parado" ? ", parado" : "") : "parado"}</small>}</span></>,
                  `${e.nome}, ${NOME_DO_TIPO[e.tipo]}${e.situacao === "parado" ? ", parado" : ""}`))}
                {mapa.cerebros.map((c) => (d.estreito && mapa.executores.some((e) => e.cerebros.includes(c.id)) ? null
                  : no(c.id, `cerebro ${c.situacao}`, <span>{c.nome}{d.estreito && <small>sem função</small>}</span>, `Cérebro ${c.nome}${c.situacao === "parado" ? ", parado" : ""}`)))}
                {funcoesDe(mapa).map((f) => { const t = tipoDa(mapa, f); return no(f.id, `funcao t-${t} ${f.situacao} ${d.lugares.get(f.id)?.lado ?? ""}`, <><i aria-hidden="true" /><span>{f.nome}</span></>,
                  `${f.nome}, ${NOME_DO_TIPO[t]}${f.situacao === "ativo" ? "" : f.situacao === "aviso" ? ", com um aviso" : ", parada"}`); })}
              </div>
            )}
          </div>
          <div className="ficha-do-no" aria-live="polite">
            {foco ? <Detalhe mapa={mapa} id={foco} /> : (
              <>
                <h3>{funcoesDe(mapa).length} funções, {agentes.length} agentes <small>{parados ? `${agentes.length - parados} trabalhando e ${parados} parado${parados > 1 ? "s" : ""}` : "todos trabalhando"}</small></h3>
                <p>As linhas ligam cada função a quem a faz, e cada agente ao seu cérebro, que é o modelo de IA. O que está tracejado existe, mas está parado. Escolha um item para ver os detalhes.</p>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

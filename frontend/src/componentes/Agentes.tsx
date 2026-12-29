// OS AGENTES NO CENTRO DA TELA: um mapa redondo, com a Cortana no meio e um setor para cada área. Dá para andar por ele,
// aproximar e escolher um item para ver os detalhes.
// Lê do motor (motor/agentes.ts), que confere a situação na hora. Só mostra: nada muda daqui.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { acesos, acesosDoTipo, aproximar, cerebrosDa, dentroDoMapa, desenhar, funcoesDe, inteiro, NOME_DO_TIPO, noSetor, tipoDa, type Camera, type Mapa, type No2D, type Situacao, type Tipo } from "../motor/agentes";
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
const LEGIVEL = 0.6; // abaixo deste tamanho, o nome das funções não se lê: ficam só os pontos, e o toque leva ao setor
const lista = (nomes: string[]) => nomes.join(", ").replace(/, ([^,]*)$/, " e $1");

/** O que se sabe do item escolhido: nome, função e cérebro primeiro. */
function Detalhe({ mapa, no, aoEscolher, aoFechar }: { mapa: Mapa; no: No2D; aoEscolher: (id: string) => void; aoFechar: () => void }) {
  const id = no.item, nome = (x: string) => [...mapa.executores, ...mapa.cerebros].find((n) => n.id === x)?.nome ?? x;
  const f = funcoesDe(mapa).find((x) => x.id === id), e = mapa.executores.find((x) => x.id === id), c = mapa.cerebros.find((x) => x.id === id), item = f ?? e ?? c;
  if (!item) return null;
  const cerebros = f ? cerebrosDa(mapa, f) : e?.cerebros ?? [], setor = mapa.areas.find((a) => a.id === no.setor);
  const faz = e ? (no.especie === "centro" ? mapa.areas : setor ? [setor] : []).flatMap((a) => a.funcoes).filter((x) => x.quem.includes(id)) : [];
  const partes: [string, ReactNode][] = [
    ["Nome", <b key="n">{item.nome}</b>],
    ["Função", item.faz],
    ...(c ? [["Cérebro de", lista(mapa.executores.filter((x) => x.cerebros.includes(id)).map((x) => x.nome)) || "ninguém ainda"], ["Onde roda", c.onde === "nuvem" ? "Na nuvem" : "Neste computador"]] as [string, ReactNode][]
      : [["Cérebro", cerebros.length ? cerebros.map((x) => <button key={x} type="button" className="ir" onClick={() => aoEscolher(x)}>{nome(x)}</button>) : "Nenhum, é código sem IA"]] as [string, ReactNode][]),
    ...(f ? [["Quem faz", lista(f.quem.map(nome))]] as [string, ReactNode][] : []),
    ...(faz.length ? [[setor ? `Em ${setor.nome}` : "Participa de", setor ? lista(faz.map((x) => x.nome)) : `${faz.length} funções`]] as [string, ReactNode][] : []),
    ...(f?.pede ? [["Quem pede", "A Cortana, pela conversa"]] as [string, ReactNode][] : []),
    ...(f?.aprova ? [["Mudanças", "Na conversa, esperam o seu Aprovar"]] as [string, ReactNode][] : []),
    ["Agora", <span key="s" className={item.situacao === "ativo" ? undefined : "alerta"}>{PALAVRA[item.situacao]}{item.como}</span>],
  ];
  return (
    <aside className={`ficha-do-no t-${e?.tipo ?? (f ? tipoDa(mapa, f) : "agente")}`} aria-live="polite" aria-label="Detalhes">
      <header><small>{f ? "Função" : e ? NOME_DO_TIPO[e.tipo] : "Cérebro"}</small><button type="button" className="discreto" onClick={aoFechar}>Fechar detalhes</button></header>
      <dl>{partes.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
    </aside>
  );
}

export function Agentes({ cortana, esfera, estado, aoFechar }: { cortana: Cortana; esfera: ReactNode; estado: ReactNode; aoFechar: () => void }) {
  const { mapa, falha, ler } = usarMapa(cortana);
  const [escolhido, setEscolhido] = useState<string>();
  const [tipo, setTipo] = useState<Tipo>();
  const [passando, setPassando] = useState<string>(); // o mouse em cima mostra as ligações sem escolher
  const [camera, setCamera] = useState<Camera>(); // sem câmera, o mapa inteiro, no tamanho da tela
  const [voando, setVoando] = useState(false); // só os saltos são animados; arrastar segue o dedo
  const [tela, setTela] = useState({ largura: 0, altura: 0 });
  const quadro = useRef<HTMLDivElement>(null);
  const dedos = useRef(new Map<number, { x: number; y: number }>());
  const arrastou = useRef(false);
  const d = useMemo(() => (mapa ? desenhar(mapa) : undefined), [mapa]);
  const pronto = !!d;
  useLayoutEffect(() => {
    const q = quadro.current;
    if (!q) return;
    const medir = () => setTela({ largura: q.clientWidth, altura: q.clientHeight });
    const olho = new ResizeObserver(medir);
    olho.observe(q);
    medir();
    return () => olho.disconnect();
  }, [pronto]);
  useEffect(() => {
    const tecla = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") { setEscolhido(undefined); setTipo(undefined); } };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);
  const tudo = d && tela.largura ? inteiro(d, tela) : undefined, agora = camera && d ? dentroDoMapa(camera, d, tela) : tudo;
  /** Muda a câmera a partir de onde ela está. */
  const mover = useCallback((muda: (c: Camera) => Camera, voo = false) => {
    if (!d || !tela.largura) return;
    setVoando(voo);
    setCamera((c) => dentroDoMapa(muda(c ? dentroDoMapa(c, d, tela) : inteiro(d, tela)), d, tela));
  }, [d, tela]);
  // A roda do mouse aproxima. Precisa ser ouvida direto, para a página não rolar junto.
  useEffect(() => {
    const q = quadro.current;
    if (!q || !d) return;
    const roda = (e: WheelEvent) => {
      e.preventDefault();
      const r = q.getBoundingClientRect(), passo = Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 30 : 1)));
      mover((c) => aproximar(c, Math.exp(-passo * 0.002), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, d, tela));
    };
    q.addEventListener("wheel", roda, { passive: false });
    return () => q.removeEventListener("wheel", roda);
  }, [d, mover, tela]);

  const desceu = (e: PointerEvent) => {
    if (e.button) return;
    if (!dedos.current.size) arrastou.current = false;
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const moveu = (e: PointerEvent<HTMLDivElement>) => {
    const antes = dedos.current.get(e.pointerId);
    if (!antes || !d) return;
    const dx = e.clientX - antes.x, dy = e.clientY - antes.y, outro = [...dedos.current].find(([id]) => id !== e.pointerId)?.[1];
    if (!arrastou.current && !outro && Math.hypot(dx, dy) < 6) return; // a mão treme: ainda é um clique
    if (!arrastou.current) { arrastou.current = true; setPassando(undefined); }
    for (const id of dedos.current.keys()) if (!e.currentTarget.hasPointerCapture(id)) e.currentTarget.setPointerCapture(id);
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!outro) { mover((c) => ({ ...c, x: c.x - dx / c.escala, y: c.y - dy / c.escala })); return; }
    const r = e.currentTarget.getBoundingClientRect(), vezes = Math.hypot(e.clientX - outro.x, e.clientY - outro.y) / Math.max(1, Math.hypot(antes.x - outro.x, antes.y - outro.y));
    const px = (e.clientX + outro.x) / 2 - r.left - r.width / 2, py = (e.clientY + outro.y) / 2 - r.top - r.height / 2;
    mover((c) => aproximar({ ...c, x: c.x - dx / 2 / c.escala, y: c.y - dy / 2 / c.escala }, vezes, px, py, d, tela));
  };
  const subiu = (e: PointerEvent) => { dedos.current.delete(e.pointerId); };
  const irAoSetor = (id: string) => { if (d) mover(() => noSetor(d, id, tela), true); };
  const teclas = (e: KeyboardEvent) => {
    const passo = 90, lado = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (lado) mover((c) => ({ ...c, x: c.x + (lado[0] * passo) / c.escala, y: c.y + (lado[1] * passo) / c.escala }), true);
    else if (e.key === "+" || e.key === "=") mover((c) => ({ ...c, escala: c.escala * 1.4 }), true);
    else if (e.key === "-") mover((c) => ({ ...c, escala: c.escala / 1.4 }), true);
    else if (e.key === "0") { setVoando(true); setCamera(undefined); }
    else return;
    e.preventDefault();
  };
  const embaixo = matchMedia("(max-width: 760px)").matches; // no telefone, os detalhes ficam embaixo do mapa, e não sobre ele
  /** Traz o item para o meio da parte livre: no computador, os detalhes cobrem 370 pontos à esquerda. */
  const mostrar = (n: No2D) => mover((c) => { const escala = Math.max(c.escala, 0.85); return { x: n.x - (embaixo ? 0 : 185 / escala), y: n.y, escala }; }, true);
  const escolher = (id: string, trazer = false) => {
    const n = d?.nos.find((x) => x.id === id);
    if (!n || !agora) return;
    setTipo(undefined);
    if (escolhido === id) { setEscolhido(undefined); return; }
    setEscolhido(id);
    // O item não pode ficar atrás dos detalhes, no canto de baixo à esquerda.
    const px = (n.x - agora.x) * agora.escala + tela.largura / 2, py = (n.y - agora.y) * agora.escala + tela.altura / 2;
    if (trazer || embaixo || (px < 390 && py > tela.altura - 380)) mostrar(n);
  };

  const foco = escolhido ?? passando;
  const luz = useMemo(() => (!mapa || !d ? undefined : foco ? acesos(mapa, d, foco) : tipo ? acesosDoTipo(mapa, d, tipo) : undefined), [mapa, d, foco, tipo]);
  const longe = !!agora && agora.escala < LEGIVEL;
  const nomeDo = (id: string) => mapa?.cerebros.find((c) => c.id === id)?.nome ?? id;
  const conteudo = (n: No2D): { classe: string; dentro: ReactNode; rotulo: string } => {
    const f = funcoesDe(mapa!).find((x) => x.id === n.item), e = mapa!.executores.find((x) => x.id === n.item), c = mapa!.cerebros.find((x) => x.id === n.item);
    const parado = (f ?? e ?? c)?.situacao === "parado" ? ", parado" : "";
    if (f) return { classe: `funcao t-${tipoDa(mapa!, f)} ${f.situacao}`, dentro: <><i aria-hidden="true" /><span>{f.nome.replace("e-mail", "e\u2011mail")}</span></>, rotulo: `Função ${f.nome}, ${NOME_DO_TIPO[tipoDa(mapa!, f)]}${f.situacao === "aviso" ? ", com um aviso" : parado}` };
    if (c) return { classe: `cerebro ${c.situacao}${n.setor ? "" : " da-nuvem"}`, dentro: <span>{c.nome}</span>, rotulo: `Cérebro ${c.nome}${parado}` };
    const cerebro = e!.tipo === "voz" ? `${e!.cerebros.length} modelos locais` : e!.cerebros.map(nomeDo).join(", ") || "sem IA";
    return { classe: `${n.especie} t-${e!.tipo} ${e!.situacao}`, dentro: <>{n.especie === "centro" && esfera}<span>{longe && e!.tipo === "codigo" ? "Código" : e!.nome}{n.especie === "quem" && <small>{cerebro}{parado}</small>}</span></>,
      rotulo: `${e!.nome}, ${NOME_DO_TIPO[e!.tipo]}, ${cerebro}${parado}` };
  };
  const quantas = (t: Tipo) => (mapa ? funcoesDe(mapa).filter((f) => tipoDa(mapa, f) === t).length : 0);
  const no = d?.nos.find((n) => n.id === escolhido);
  return (
    <section className="agentes" aria-label="Agentes">
      <header>
        <div><h2>Agentes</h2><div className="estado">{estado}</div></div>
        <button type="button" className="discreto" onClick={aoFechar}>Fechar</button>
      </header>
      {cortana.conversa.pedidos.length > 0 && <p className="espera">Há um pedido esperando a sua aprovação na conversa. <button type="button" className="discreto" onClick={aoFechar}>Ver</button></p>}
      {falha && <p className="alerta" role="alert">{falha} <button type="button" className="discreto" onClick={ler}>Tentar de novo</button></p>}
      {!mapa && !falha && <p role="status">Montando o mapa.</p>}
      {mapa && d && (
        <>
          <div className="filtros" role="group" aria-label="Destacar no mapa">
            {TIPOS.map((t) => (
              <button key={t} type="button" className={`discreto t-${t}`} aria-pressed={tipo === t} onClick={() => { setEscolhido(undefined); setTipo(tipo === t ? undefined : t); }}>
                <i aria-hidden="true" />{t === "agente" ? "Agentes" : t === "voz" ? "Voz" : "Código, sem IA"} <small>{quantas(t)}</small>
              </button>
            ))}
          </div>
          <div className="palco-do-mapa">
            <div className="quadro" ref={quadro} tabIndex={0} role="group" aria-label="Mapa. Arraste para andar; as setas também andam, e mais e menos aproximam e afastam."
              onPointerDown={desceu} onPointerMove={moveu} onPointerUp={subiu} onPointerCancel={subiu} onPointerLeave={(e) => { if (!arrastou.current) subiu(e); }} onKeyDown={teclas}
              onScroll={(e) => { e.currentTarget.scrollTo(0, 0); }}
              onClickCapture={(e) => { if (arrastou.current) { e.stopPropagation(); e.preventDefault(); arrastou.current = false; } }}>
              {agora && (
                <div className={`mapa${longe ? " longe" : ""}${voando ? " voando" : ""}`} style={{ transform: `scale(${agora.escala}) translate(${-agora.x}px, ${-agora.y}px)` }}>
                  <svg width="1" height="1">
                    {d.setores.map((s) => {
                      const letra = Math.min(58, Math.max(26, 13 / agora.escala), (s.arco * 0.92) / (s.nome.length * 0.56));
                      return (
                        <g key={s.id} className={`setor${luz && !d.nos.some((n) => n.setor === s.id && luz.has(n.id)) ? " apagado" : ""}`} role="button" tabIndex={0} aria-label={`Ir ao setor ${s.nome}`}
                          onClick={() => irAoSetor(s.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); irAoSetor(s.id); } }}>
                          <path d={s.fundo} />
                          <path id={`arco-${s.id}`} className="arco" d={s.borda} />
                          <text style={{ fontSize: letra }}><textPath href={`#arco-${s.id}`} startOffset="50%" textAnchor="middle">{s.nome}</textPath></text>
                        </g>
                      );
                    })}
                    <g className="ligacoes" aria-hidden="true">
                      {d.ligacoes.map((l) => {
                        const acesa = !!luz && luz.has(l.de) && luz.has(l.para);
                        return l.longe && !acesa ? null : <path key={`${l.de}-${l.para}`} d={l.d} className={`t-${l.tipo}${l.parado ? " parado" : ""}${luz ? (acesa ? " aceso" : " apagado") : ""}`} />;
                      })}
                    </g>
                  </svg>
                  {d.nos.map((n) => {
                    const { classe, dentro, rotulo } = conteudo(n);
                    return (
                      <button key={n.id} type="button" className={`no ${classe}${luz && !luz.has(n.id) ? " apagado" : ""}`} style={{ left: n.x - n.largura / 2, top: n.y - n.altura / 2, width: n.largura, height: n.altura }}
                        aria-pressed={escolhido === n.id} aria-label={rotulo} onClick={() => escolher(n.id)}
                        onPointerEnter={(e) => { if (e.pointerType === "mouse" && !arrastou.current) setPassando(n.id); }} onPointerLeave={() => setPassando(undefined)}
                        onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) mostrar(n); }}>{dentro}</button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="lentes" role="group" aria-label="Tamanho do mapa">
              <button type="button" className="discreto" aria-label="Aproximar" onClick={() => mover((c) => ({ ...c, escala: c.escala * 1.5 }), true)}>+</button>
              <button type="button" className="discreto" aria-label="Afastar" onClick={() => mover((c) => ({ ...c, escala: c.escala / 1.5 }), true)}>−</button>
              <button type="button" className="discreto" onClick={() => { setVoando(true); setCamera(undefined); }}>Ver tudo</button>
            </div>
            {no ? <Detalhe mapa={mapa} no={no} aoEscolher={(id) => escolher(id, true)} aoFechar={() => setEscolhido(undefined)} /> : !camera && <p className="dica-do-mapa">Arraste para andar. Toque em um setor para chegar perto e em um item para ver os detalhes.</p>}
          </div>
        </>
      )}
    </section>
  );
}

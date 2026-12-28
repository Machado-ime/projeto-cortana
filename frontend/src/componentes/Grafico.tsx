// OS DESENHOS DO PAINEL SAÚDE, em SVG, sem biblioteca. Um buraco na linha é um dia sem medida, nunca um zero.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { comUnidade, costume, escala, escrever, faixaEscrita, FASES, MEDIDAS, porFase, type DiaDeSaude, type Medida, type Sono } from "../motor/saude";
import { duracao, minutos } from "../motor/tarefas";

const curto = (data: string) => `${data.slice(8)}/${data.slice(5, 7)}`;
const ALTO = 190, TOPO = 10, PE = 22, LADO = 44;

/** O desenho acompanha a largura de verdade, para o texto não esticar. */
function usarLargura() {
  const caixa = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(0);
  useEffect(() => {
    const olho = new ResizeObserver(([e]) => setLargura(Math.floor(e.contentRect.width)));
    olho.observe(caixa.current!);
    return () => olho.disconnect();
  }, []);
  return { caixa, largura };
}

type Desenho = { x: (i: number) => number; y: (v: number) => number; vao: number; /** Um lugar de 0 a 1, em pontos da tela. */ em: (lugar: number) => number; pe: number; direita: number; visto?: number };
/** Eixos, linhas de fundo e a leitura do ponto mais perto do mouse ou do dedo. */
export function Quadro({ rotulo, quantos, lugares, marcas, marca = String, embaixo, dica, aoEscolher, children }: {
  rotulo: string; quantos: number; /** De 0 a 1. Sem isto, os pontos ficam a distâncias iguais. */ lugares?: number[]; marcas: number[]; marca?: (v: number) => string; embaixo: (i: number) => string | undefined;
  dica: (i: number) => ReactNode; aoEscolher?: (i: number) => void; children: (d: Desenho) => ReactNode;
}) {
  const { caixa, largura } = usarLargura();
  const [visto, setVisto] = useState<number>();
  const vao = Math.max(0, largura - LADO - 8) / quantos, em = (l: number) => LADO + 10 + l * Math.max(0, largura - LADO - 28), x = (i: number) => (lugares ? em(lugares[i]) : LADO + vao * (i + 0.5));
  const [menor, maior] = [marcas[0], marcas.at(-1)!], y = (v: number) => TOPO + (1 - (v - menor) / (maior - menor)) * (ALTO - TOPO - PE);
  const perto = (e: React.PointerEvent) => {
    const aqui = e.clientX - caixa.current!.getBoundingClientRect().left;
    return lugares ? lugares.reduce((m, _, i) => (Math.abs(x(i) - aqui) < Math.abs(x(m) - aqui) ? i : m), 0) : Math.max(0, Math.min(quantos - 1, Math.floor((aqui - LADO) / vao)));
  };
  const lido = visto !== undefined && visto < quantos ? dica(visto) : undefined;
  return (
    <div className="quadro" ref={caixa}>
      {largura > 0 && (
        <svg width={largura} height={ALTO} role="img" aria-label={rotulo} className={aoEscolher && "escolhe"}
          onPointerMove={(e) => setVisto(perto(e))} onPointerLeave={() => setVisto(undefined)} onClick={(e) => aoEscolher?.(perto(e as unknown as React.PointerEvent))}>
          {marcas.map((m) => <g key={m}><line className="grade" x1={LADO} x2={largura - 8} y1={y(m)} y2={y(m)} /><text x={LADO - 8} y={y(m)} className="lado">{marca(m)}</text></g>)}
          {Array.from({ length: quantos }, (_, i) => embaixo(i) && <text key={i} x={x(i)} y={ALTO - 7}>{embaixo(i)}</text>)}
          {children({ x, y, vao, em, pe: ALTO - 7, direita: largura - 8, visto })}
        </svg>
      )}
      {lido && <div className="dica" style={{ left: Math.max(80, Math.min(largura - 80, x(visto!))) }}>{lido}</div>}
    </div>
  );
}

/** Uma medida nos últimos dias. O clique escolhe o dia. */
export function Historia({ dias, janela, medida, data, aoEscolher }: { dias: DiaDeSaude[]; janela: DiaDeSaude[]; medida: Medida; data: string; aoEscolher: (data: string) => void }) {
  const m = MEDIDAS[medida], faixa = costume(dias, medida, data), dupla = medida === "pressao", horas = medida === "sono" ? 60 : 1;
  const valores = janela.flatMap((d) => [d.valores[medida], dupla ? d.minima : undefined]).filter((v) => v !== undefined);
  if (!valores.length) return <p className="fraco">Nenhuma medida nestes dias.</p>;
  const todos = faixa ? [...valores, faixa.de, faixa.ate] : valores;
  const marcas = escala(Math.min(...todos) / horas, Math.max(...todos) / horas, m.barras).map((v) => v * horas);
  const cada = Math.ceil(janela.length / 7);
  const series: [classe: string, ler: (d: DiaDeSaude) => number | undefined][] = [["", (d) => d.valores[medida]], ...(dupla ? [["segunda", (d: DiaDeSaude) => d.minima] as [string, (d: DiaDeSaude) => number | undefined]] : [])];
  return (
    <>
      <Quadro rotulo={`${m.nome}, ${janela.length} dias. Os valores estão na tabela, mais abaixo.`} quantos={janela.length} marcas={marcas}
        marca={(v) => (horas > 1 ? `${v / 60} h` : v.toLocaleString("pt-BR"))} embaixo={(i) => ((janela.length - 1 - i) % cada === 0 ? curto(janela[i].data) : undefined)}
        aoEscolher={(i) => aoEscolher(janela[i].data)}
        dica={(i) => { const d = janela[i], v = d.valores[medida]; return <><strong>{v === undefined ? "Sem medida" : comUnidade(medida, v, d.minima)}</strong><span>{curto(d.data)}</span></>; }}>
        {({ x, y, vao, direita, visto }) => {
          const escolhido = janela.findIndex((d) => d.data === data), largo = Math.min(24, vao - 2), chao = y(marcas[0]);
          return (
            <>
              {faixa && <rect className="costume" x={LADO} width={direita - LADO} y={y(faixa.ate)} height={Math.max(2, y(faixa.de) - y(faixa.ate))} />}
              {escolhido >= 0 && <line className="escolhido" x1={x(escolhido)} x2={x(escolhido)} y1={TOPO} y2={chao} />}
              {m.barras
                ? janela.map((d, i) => { const v = d.valores[medida]; if (!v) return null; const t = y(v), r = Math.min(4, largo / 2, chao - t), e = x(i) - largo / 2;
                  return <path key={d.data} className={`barra-do-dia${d.data === data ? " atual" : ""}${visto === i ? " visto" : ""}`} d={`M${e} ${chao}V${t + r}q0 ${-r} ${r} ${-r}h${largo - 2 * r}q${r} 0 ${r} ${r}V${chao}z`} />; })
                : series.map(([classe, ler]) => {
                  const pontos = janela.flatMap((d, i) => { const v = ler(d); return v === undefined ? [] : [{ i, v, data: d.data }]; });
                  const linha = pontos.map((p, k) => `${k && (m.avulsa || pontos[k - 1].i === p.i - 1) ? "L" : "M"}${x(p.i)} ${y(p.v)}`).join("");
                  return (
                    <g key={classe} className={`serie ${classe}`}>
                      <path d={linha} />
                      {pontos.filter((p, k) => m.avulsa || p.data === data || p.i === visto || (pontos[k - 1]?.i !== p.i - 1 && pontos[k + 1]?.i !== p.i + 1)).map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={p.data === data ? 5 : 4} />)}
                    </g>
                  );
                })}
            </>
          );
        }}
      </Quadro>
      <p className="chaves">
        {dupla && <><span><i className="traco" />Máxima</span><span><i className="traco segunda" />Mínima</span></>}
        {faixa ? <span><i className="area" />Seu costume{dupla ? " na máxima" : ""}: {faixaEscrita(medida, faixa)}{m.unidade && ` ${m.unidade}`}</span> : <span>Ainda há poucas medidas para dizer qual é o seu costume.</span>}
      </p>
    </>
  );
}

/** Do menor ao maior batimento em cada hora do dia. */
export function Batimentos({ dia }: { dia: DiaDeSaude }) {
  if (!dia.batimentos.length) return <p className="fraco">Sem batimentos neste dia.</p>;
  const por = new Map(dia.batimentos.map((b) => [b.hora, b]));
  const marcas = escala(Math.min(...dia.batimentos.map((b) => b.menor)), Math.max(...dia.batimentos.map((b) => b.maior)));
  return (
    <Quadro rotulo="Batimentos por hora. Os valores estão na tabela, mais abaixo." quantos={24} marcas={marcas} embaixo={(h) => (h % 6 === 0 ? `${h}h` : undefined)}
      dica={(h) => { const b = por.get(h); return <><strong>{b ? `${b.menor} a ${b.maior} bpm` : "Sem medida"}</strong><span>{h}h às {h + 1}h</span></>; }}>
      {({ x, y, vao, visto }) => dia.batimentos.map((b) => {
        const largo = Math.min(10, vao - 2);
        return <rect key={b.hora} className={`barra-do-dia atual${visto === b.hora ? " visto" : ""}`} x={x(b.hora) - largo / 2} width={largo} y={y(b.maior)} height={Math.max(largo, y(b.menor) - y(b.maior))} rx={largo / 2} />;
      })}
    </Quadro>
  );
}

const relogio = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** A noite, em quatro linhas: cada fase na sua, com o total ao lado. */
export function Noite({ sono, semFases }: { sono?: Sono; semFases: boolean }) {
  const { caixa, largura } = usarLargura();
  const total = sono?.trechos.reduce((t, x) => t + x.minutos, 0) ?? 0, inicio = sono ? minutos(sono.de) : 0;
  const ESQ = 122, L = 30, escalaX = Math.max(0, largura - ESQ - 4) / (total || 1);
  let passou = 0;
  return (
    <div className="quadro" ref={caixa}>
      {!sono ? <p className="fraco">{semFases ? "Chegou só a duração desta noite, sem as fases." : "Sem sono medido nesta noite."}</p> : largura > 0 && (
        <svg width={largura} height={L * 4 + 24} role="img" aria-label={`Dormiu às ${sono.de} e acordou às ${relogio(inicio + total)}. ${porFase(sono).map((f) => `${f.nome}: ${duracao(f.minutos)}`).join(", ")}.`}>
          {porFase(sono).map((f, i) => (
            <g key={f.fase}>
              <line className="grade" x1={ESQ} x2={largura - 4} y1={L * i + 15} y2={L * i + 15} />
              <text className="nome" x={0} y={L * i + 9}>{f.nome}</text><text className="tempo" x={0} y={L * i + 23}>{duracao(f.minutos)}</text>
            </g>
          ))}
          {sono.trechos.map((t, i) => {
            const de = passou, linha = FASES.findIndex(([f]) => f === t.fase);
            passou += t.minutos;
            return <rect key={i} className="barra-do-dia atual" x={ESQ + de * escalaX} width={Math.max(2, t.minutos * escalaX - 1)} y={L * linha + 7} height={16} rx={3}><title>{`${FASES[linha][1]}, ${relogio(inicio + de)} a ${relogio(inicio + de + t.minutos)}`}</title></rect>;
          })}
          <text className="comeco" x={ESQ} y={L * 4 + 14}>{sono.de}</text><text className="fim" x={largura - 4} y={L * 4 + 14}>{relogio(inicio + total)}</text>
        </svg>
      )}
    </div>
  );
}

/** A linha pequena dentro do botão de cada medida. */
export function Fio({ janela, medida }: { janela: DiaDeSaude[]; medida: Medida }) {
  const v = janela.flatMap((d, i) => (d.valores[medida] === undefined ? [] : [{ i, v: d.valores[medida]! }]));
  if (v.length < 2) return <svg viewBox="0 0 100 24" aria-hidden="true" />;
  const menor = Math.min(...v.map((p) => p.v)), folga = Math.max(...v.map((p) => p.v)) - menor || 1;
  return <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path d={v.map((p, k) => `${k ? "L" : "M"}${(p.i / (janela.length - 1)) * 100} ${21 - ((p.v - menor) / folga) * 18}`).join("")} /></svg>;
}

export function Tabela({ janela }: { janela: DiaDeSaude[] }) {
  const medidas = Object.keys(MEDIDAS) as Medida[];
  return (
    <div className="tabela" tabIndex={0}>
      <table>
        <thead><tr><th>Dia</th>{medidas.map((m) => <th key={m}>{MEDIDAS[m].nome}{MEDIDAS[m].unidade && ` (${MEDIDAS[m].unidade})`}</th>)}</tr></thead>
        <tbody>{janela.toReversed().map((d) => <tr key={d.data}><td>{curto(d.data)}</td>{medidas.map((m) => <td key={m}>{d.valores[m] === undefined ? "–" : escrever(m, d.valores[m]!, d.minima)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
export function TabelaDasHoras({ dia }: { dia: DiaDeSaude }) {
  return <div className="tabela" tabIndex={0}><table><thead><tr><th>Hora</th><th>Menor (bpm)</th><th>Maior (bpm)</th></tr></thead><tbody>{dia.batimentos.map((b) => <tr key={b.hora}><td>{b.hora}h</td><td>{b.menor}</td><td>{b.maior}</td></tr>)}</tbody></table></div>;
}

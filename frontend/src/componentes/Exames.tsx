// A ABA MEDIDAS DA NUTRIÇÃO: os resultados que vieram no papel, com a data de cada um. As outras abas são da página da Nutrição; esta é da Cortana, que guarda os exames.

import { useState } from "react";
import { dataCurta, escreverExame, MEDIDAS_DE_EXAME, mudanca, noTempo, ORDEM_DOS_EXAMES, pontosDe, type Exames as Dados, type MedidaDeExame, type Ponto } from "../motor/exames";
import { escala } from "../motor/saude";
import { Quadro } from "./Grafico";

function Linha({ pontos, medida, meta }: { pontos: Ponto[]; medida: MedidaDeExame; meta?: [number, number] }) {
  const { nome, unidade } = MEDIDAS_DE_EXAME[medida], v = [...pontos.map((p) => p.valor), ...(meta ?? [])];
  const { lugares, anos } = noTempo(pontos.map((p) => p.data));
  return (
    <>
      <Quadro rotulo={`${nome} em ${pontos.length} exames. Os valores estão na tabela, mais abaixo.`} quantos={pontos.length} marcas={escala(Math.min(...v), Math.max(...v))} marca={(m) => m.toLocaleString("pt-BR")}
        lugares={lugares} embaixo={() => undefined} dica={(i) => <><strong>{escreverExame(pontos[i].valor)} {unidade}</strong><span>{dataCurta(pontos[i].data)}</span></>}>
        {({ x, y, em, pe, direita, visto }) => (
          <>
            {meta && <rect className="costume" x={em(0)} width={direita - em(0)} y={y(meta[1])} height={y(meta[0]) - y(meta[1])} />}
            {anos.map((a) => <text key={a.ano} x={em(a.lugar)} y={pe}>{a.ano}</text>)}
            <g className="serie">
              <path d={pontos.map((p, i) => `${i ? "L" : "M"}${x(i)} ${y(p.valor)}`).join("")} />
              {pontos.map((p, i) => <circle key={p.data} cx={x(i)} cy={y(p.valor)} r={visto === i || i === pontos.length - 1 ? 5 : 4} />)}
            </g>
          </>
        )}
      </Quadro>
      {meta && <p className="chaves"><span><i className="area" />Meta escrita no mapa: {meta[0].toLocaleString("pt-BR")} a {meta[1].toLocaleString("pt-BR")} {unidade}</span></p>}
    </>
  );
}

export function Exames({ exames }: { exames: Dados }) {
  const [medida, setMedida] = useState<MedidaDeExame>("peso");
  const { medicoes, laudos } = exames, ultima = medicoes.at(-1), pontos = pontosDe(exames, medida), notas = medicoes.filter((m) => m.nota);
  return (
    <>
      {ultima && (
        <>
          <div className="quando"><h3>Último exame<small>{dataCurta(ultima.data)}{exames.altura ? `, altura ${exames.altura} cm` : ""}{exames.retorno ? `. Retorno: ${exames.retorno}` : ""}</small></h3></div>
          <div className="medidas" role="group" aria-label="Escolha a medida do gráfico">
            {ORDEM_DOS_EXAMES.map((m) => {
              const p = pontosDe(exames, m), fim = p.at(-1), { nome, unidade } = MEDIDAS_DE_EXAME[m];
              return fim && (
                <button key={m} type="button" aria-pressed={medida === m} onClick={() => setMedida(m)}>
                  <span>{nome}{fim.data !== ultima.data && ` em ${dataCurta(fim.data)}`}</span><strong>{escreverExame(fim.valor)}<small>{unidade}</small></strong><em>{mudanca(p, m)}</em>
                </button>
              );
            })}
          </div>
          <section aria-label={MEDIDAS_DE_EXAME[medida].nome}>
            <h4>{MEDIDAS_DE_EXAME[medida].nome} <small>em {pontos.length} {pontos.length === 1 ? "exame" : "exames"}</small></h4>
            {pontos.length > 0 && <Linha pontos={pontos} medida={medida} meta={exames.meta?.[medida]} />}
          </section>
        </>
      )}
      {laudos.toReversed().map((l) => (
        <section key={l.data + l.nome} aria-label={l.nome}>
          <h4>{l.nome} <small>{dataCurta(l.data)}</small></h4>
          <div className="tabela laudo" tabIndex={0}><table><thead><tr><th>Medida</th><th>Resultado</th><th>Referência do laudo</th></tr></thead>
            <tbody>{l.itens.map((i) => <tr key={i.nome}><td>{i.nome}</td><td>{i.valor}</td><td>{i.referencia ?? "–"}</td></tr>)}</tbody></table></div>
        </section>
      ))}
      {medicoes.length > 0 && (
        <details open><summary>Todos os exames em tabela</summary>
          <div className="tabela" tabIndex={0}><table><thead><tr><th>Data</th>{ORDEM_DOS_EXAMES.map((m) => <th key={m}>{MEDIDAS_DE_EXAME[m].nome} ({MEDIDAS_DE_EXAME[m].unidade})</th>)}</tr></thead>
            <tbody>{medicoes.toReversed().map((d) => <tr key={d.data}><td>{dataCurta(d.data)}</td>{ORDEM_DOS_EXAMES.map((m) => <td key={m}>{d.valores[m] === undefined ? "–" : escreverExame(d.valores[m]!)}</td>)}</tr>)}</tbody></table></div>
        </details>
      )}
      {notas.map((m) => <p key={m.data} className="fraco">{dataCurta(m.data)}: {m.nota}</p>)}
      <p className="fraco">Resultados copiados dos seus exames, guardados só neste computador. As referências são as do próprio laudo. A Cortana não lê esta aba, e isto não é um diagnóstico.</p>
    </>
  );
}

// O dia em volta da esfera, das 6h à meia-noite. Por fora, a agenda; por dentro, o que há para
// fazer. É um desenho do que a lista ao lado já diz: nada aqui é a única forma de ver ou de mexer.

import type { ReactNode } from "react";
import { minutos, type Momento } from "../motor/tarefas";

const CENTRO = 150, AGENDA = 131, FAZER = 118, MEIO = 124.5, GROSSURA = 8;
const COMECO = 135, VOLTA = 270; // o vão de baixo guarda a hora

const ponto = (raio: number, grau: number) => {
  const a = (grau * Math.PI) / 180;
  return `${(CENTRO + raio * Math.cos(a)).toFixed(2)} ${(CENTRO + raio * Math.sin(a)).toFixed(2)}`;
};
const arco = (raio: number, de: number, ate: number) => `M${ponto(raio, de)}A${raio} ${raio} 0 ${ate - de > 180 ? 1 : 0} 1 ${ponto(raio, ate)}`;
const risco = (grau: number, de: number, ate: number) => `M${ponto(de, grau)}L${ponto(ate, grau)}`;
/** Um horário: um arco de pontas redondas, com um respiro até o vizinho. Curto demais, vira um ponto. */
function trecho(raio: number, de: number, ate: number): string {
  const ponta = ((GROSSURA / 2 + 1) / raio) * (180 / Math.PI);
  return ate - de > 2 * ponta + 0.5 ? arco(raio, de + ponta, ate - ponta) : `M${ponto(raio, (de + ate) / 2)}h.01`;
}

type Props = {
  linha: Momento[]; proposta: boolean; minuto?: number; grande: string; pequeno: string; rotulo: string;
  foco?: string; aoFocar: (id?: string) => void; aoEscolher: (id: string) => void; children: ReactNode;
};

/** `minuto`: a hora de agora, só no dia de hoje. `children`: a esfera, no meio. */
export function Mostrador({ linha, proposta, minuto, grande, pequeno, rotulo, foco, aoFocar, aoEscolher, children }: Props) {
  const inicio = Math.min(6, ...linha.map((m) => Math.floor(minutos(m.de) / 60)));
  const grau = (m: number) => COMECO + ((m - inicio * 60) * VOLTA) / ((24 - inicio) * 60);
  const agora = minuto === undefined ? undefined : Math.max(COMECO, grau(minuto));
  const visto = linha.find((m) => m.id === foco);
  return (
    <div className="mostrador">
      {children}
      <svg viewBox="0 0 300 268" role="img" aria-label={rotulo}>
        <path className="trilho" d={arco(MEIO, COMECO, COMECO + VOLTA)} />
        {agora !== undefined && agora > COMECO && <path className="decorrido" d={arco(MEIO, COMECO, agora)} />}
        {Array.from({ length: 25 - inicio }, (_, n) => inicio + n).map((h) => {
          const [x, y] = ponto(143, grau(h * 60)).split(" ");
          return h % 3 ? <path key={h} className="hora" d={risco(grau(h * 60), 141, 143.5)} /> : <text key={h} x={x} y={y}>{h}</text>;
        })}
        {linha.map((m) => {
          const de = minutos(m.de), ate = m.ate ? minutos(m.ate) : de, compromisso = m.tipo === "compromisso";
          const d = trecho(compromisso ? AGENDA : FAZER, grau(de), grau(Math.max(de, ate)));
          const passou = m.feito || (minuto !== undefined && ate <= minuto);
          const classes = ["arco", compromisso ? "agenda" : "fazer", passou && "passou", m.livre && "livre", m.conflito && "conflito", proposta && m.bloco && "proposto", m.id === foco && "visto"];
          return (
            <g key={m.id} className={classes.filter(Boolean).join(" ")} onPointerEnter={() => aoFocar(m.id)} onPointerLeave={() => aoFocar()} onClick={() => aoEscolher(m.id)}>
              <path d={d} /><path className="alcance" d={d} />
            </g>
          );
        })}
        {agora !== undefined && <path className="ponteiro" d={risco(agora, 111, 138)} />}
      </svg>
      <p className="vao" aria-hidden="true">
        {visto ? <><b className="menor">{visto.de}{visto.ate && ` às ${visto.ate}`}</b><span>{visto.titulo}</span></> : <><b>{grande}</b><span>{pequeno}</span></>}
      </p>
    </div>
  );
}

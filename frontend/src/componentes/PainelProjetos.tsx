// O PAINEL PROJETOS: as tarefas abertas do OpenProject, da última vez em que ele esteve ligado.
// Ele fica desligado para poupar memória; daqui ele liga, abre e desliga. Mudar um projeto é
// nele ou pela conversa.

import { useEffect, useState } from "react";
import { DE_FORA, OPENPROJECT } from "../configuracao";
import { chave, diaEHora, nomeDoDia, porProjeto, type DiaNaTela, type Passo } from "../motor/tarefas";
import { buscar, type Cortana } from "../usarCortana";

type Copia = NonNullable<DiaNaTela["projetos"]>;

function Tarefa({ passo: p, hoje, link }: { passo: Passo; hoje: string; link: boolean }) {
  const atrasada = !!p.prazo && p.prazo < hoje;
  const notas = [p.prazo && `${atrasada ? "venceu" : "até"} ${nomeDoDia(p.prazo, hoje)}`, p.progresso > 0 && `${p.progresso}% feito`, p.com && `com ${p.com}`].filter(Boolean).join(", ");
  return (
    <li>
      {link ? <a href={`${OPENPROJECT}/work_packages/${p.numero}`} target="_blank" rel="noopener noreferrer">{p.titulo}</a> : p.titulo}
      {notas && <small className={atrasada ? "alerta" : undefined}>{notas}</small>}
    </li>
  );
}

export function PainelProjetos({ cortana }: { cortana: Cortana }) {
  const [copia, setCopia] = useState<Copia | null>();
  const [mudando, setMudando] = useState(false);
  const { conexao, conversa } = cortana;
  const { openproject: situacao = "ausente", openprojectSemUso: semUso } = conversa;
  // O motor avisa a tela quando renova a cópia.
  useEffect(() => { if (conexao === "conectada") void buscar<Copia | null>("projetos").then(setCopia, () => setCopia((c) => c ?? null)); }, [conexao, conversa.mensagens]);

  const mudar = async (acao: "ligar" | "desligar") => { setMudando(true); await cortana.openproject(acao); setMudando(false); };
  const parado = mudando || conexao !== "conectada", hoje = chave(new Date()), ligado = situacao === "ligado";
  const grupos = porProjeto(copia?.tarefas ?? [], hoje, Infinity);
  return (
    <>
      {grupos.length > 0 && (
        <div className="lista-de-projetos" tabIndex={0}>
          {grupos.map((g) => (
            <section key={g.nome}>
              <h3>{g.nome} <small>{g.passos.length === 1 ? "1 aberta" : `${g.passos.length} abertas`}</small></h3>
              <ul>{g.passos.map((p) => <Tarefa key={p.numero} passo={p} hoje={hoje} link={ligado && !DE_FORA} />)}</ul>
            </section>
          ))}
        </div>
      )}
      {copia && !grupos.length && <p>Nenhuma tarefa aberta nos projetos.</p>}
      {situacao === "ausente" ? <p>O OpenProject não está instalado neste computador.</p> : (
        <div className="pe">
          <p role="status">
            {copia && `Lido ${diaEHora(copia.em)}. `}
            {{
              desligado: `${semUso ? `Desliguei o OpenProject ${diaEHora(semUso)}, depois de 1 hora sem uso` : "O OpenProject está desligado, para poupar memória"}. ${copia ? "Ligue para mudar algo ou ver o que já foi feito" : "Ligue uma vez, e eu guardo as tarefas para mostrar aqui"}; leva uns dois minutos.`,
              ligando: "Ligando o OpenProject. Leva cerca de dois minutos.",
              ligado: "O OpenProject está ligado. Depois de 1 hora sem uso, eu desligo sozinha.",
            }[situacao]}
          </p>
          <div className="acoes">
            {situacao === "desligado" && <button type="button" className="discreto aprovar" disabled={parado} onClick={() => void mudar("ligar")}>{mudando ? "Ligando" : "Ligar o OpenProject"}</button>}
            {ligado && !DE_FORA && <a className="discreto aprovar" href={OPENPROJECT} target="_blank" rel="noopener noreferrer">Abrir o OpenProject</a>}
            {situacao !== "desligado" && <button type="button" className="discreto" disabled={parado} onClick={() => void mudar("desligar")}>{mudando ? "Desligando" : "Desligar"}</button>}
          </div>
        </div>
      )}
      {cortana.falha && <p role="alert">{cortana.falha}</p>}
    </>
  );
}

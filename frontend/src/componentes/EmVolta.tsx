// O que fica em volta do dia, no painel Tarefas: as refeições e os próximos passos dos projetos.
// Os dois só mostram. Registrar uma refeição é pela conversa; mudar um projeto é no OpenProject.

import { useState } from "react";
import { nomeDoDia, porProjeto, type DiaNaTela, type Refeicoes as Comida } from "../motor/tarefas";
import type { Fazer } from "../usarDia";

// O nome curto cabe embaixo da bolinha.
const REFEICOES: [nome: string, curto: string][] = [["café da manhã", "café"], ["colação", "colação"], ["almoço", "almoço"], ["lanche", "lanche"], ["jantar", "jantar"], ["ceia", "ceia"]];
const maiuscula = (t: string) => t[0].toUpperCase() + t.slice(1);
const inteiro = (n: number) => Math.round(n).toLocaleString("pt-BR");
const NUTRIENTES: Record<string, string> = { kcal: "calorias", proteina: "proteína", carboidrato: "carboidrato", gordura: "gordura", fibra: "fibra" };

export function Refeicoes({ comida, dia, hoje, aoEscrever }: { comida: Comida; dia: string; hoje: string; aoEscrever: (texto: string) => void }) {
  const [escolhida, setEscolhida] = useState<string>();
  if ("falha" in comida) return <section className="refeicoes"><h3>Refeições</h3><p className="fraco">{comida.falha}</p></section>;
  const ehHoje = dia === hoje;
  const comido = (nome: string) => ehHoje ? comida.hoje.find((r) => r.nome === nome)?.itens ?? [] : [];
  const prato = (nome: string) => comida.planejadas.filter((p) => p.dia === dia && p.nome === nome).map((p) => p.prato).join(", ");
  const planejadas = REFEICOES.filter(([nome]) => prato(nome));
  if (!ehHoje && !planejadas.length) return null;
  const nome = escolhida ?? (ehHoje ? comida.agora : planejadas[0][0]);
  const itens = comido(nome), planejado = prato(nome);
  return (
    <section className="refeicoes">
      <h3>Refeições</h3>
      <ul>
        {REFEICOES.map(([n, curto]) => {
          const situacao = comido(n).length ? "registrada" : prato(n) ? "planejada" : "vazia";
          return (
            <li key={n}>
              <button type="button" className={ehHoje && n === comida.agora ? `${situacao} agora` : situacao} aria-pressed={n === nome} aria-label={`${maiuscula(n)}: ${situacao === "vazia" ? "nada anotado" : situacao}`} onClick={() => setEscolhida(n)}>
                <svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7.500" />{situacao === "registrada" && <path d="M5.500 9.300l2.500 2.500 4.500-5" />}{situacao === "planejada" && <circle className="miolo" cx="9" cy="9" r="2.500" />}</svg>
                {curto}
              </button>
            </li>
          );
        })}
      </ul>
      <p>
        <b>{maiuscula(nome)}:</b> {itens.length ? itens.join(", ") : planejado ? `planejado: ${planejado}` : ehHoje ? "nada anotado ainda" : "nada planejado"}
        {ehHoje && <button type="button" className="discreto" onClick={() => aoEscrever(`${/^c(ol|ei)/.test(nome) ? "Na" : "No"} ${nome} eu comi `)}>Registrar</button>}
      </p>
      {ehHoje && comida.total && <p className="fraco">Hoje, {comida.total.faltam && "pelo menos "}{inteiro(comida.total.kcal)} kcal e {inteiro(comida.total.proteina)} g de proteína.</p>}
      {ehHoje && comida.metas.length > 0 && <p className="fraco">{comida.metas.map((m) => `${maiuscula(NUTRIENTES[m.nutriente] ?? m.nutriente)}: ${m.texto}`).join(". ")}.</p>}
    </section>
  );
}

/** Dois passos por projeto. A cópia é de quando o OpenProject esteve ligado, e a hora dela aparece. */
export function Projetos({ projetos, dia, hoje, planejavel, noPlano, desligado, fazer }: { projetos: DiaNaTela["projetos"]; dia: string; hoje: string; planejavel: boolean; noPlano: Set<number | undefined>; desligado: boolean; fazer: Fazer }) {
  const grupos = projetos ? porProjeto(projetos.tarefas.filter((p) => !noPlano.has(p.numero)), hoje) : [];
  const lido = projetos && new Date(projetos.em);
  const visto = lido && (lido.toDateString() === new Date().toDateString() ? `às ${lido.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : `em ${lido.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`);
  return (
    <section className="projetos">
      <h3>Projetos{visto && <small>vistos {visto}</small>}</h3>
      {!projetos && <p className="fraco">Eu leio os próximos passos quando o OpenProject está ligado. Ligue em Projetos, no menu.</p>}
      {projetos && !grupos.length && <p className="fraco">Nenhum passo em aberto{noPlano.size > 0 && projetos.tarefas.length > 0 ? " fora do plano" : ""}.</p>}
      {grupos.map((g) => (
        <div key={g.nome}>
          <h4>{g.nome}{g.mais > 0 && <small>e mais {g.mais}</small>}</h4>
          <ul>
            {g.passos.map((p) => (
              <li key={p.numero}>
                <span>{p.titulo}{p.prazo && <small className={p.prazo < hoje ? "alerta" : undefined}>{p.prazo < hoje ? `venceu ${nomeDoDia(p.prazo, hoje)}` : `até ${nomeDoDia(p.prazo, hoje)}`}</small>}</span>
                {planejavel && <button type="button" className="discreto" disabled={desligado} title="Uma hora, no primeiro horário livre" onClick={() => void fazer("roteiro", { dia, acao: "incluir", projeto: p.numero, minutos: 60 })}>{dia === hoje ? "Fazer hoje" : "Fazer amanhã"}</button>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

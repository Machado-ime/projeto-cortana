// O que fica em volta do dia, no painel Tarefas: as refeições e os próximos passos dos projetos.
// A refeição é anotada aqui mesmo, sem o Claude; mudar um projeto é pela conversa ou no OpenProject.

import { useState, type FormEvent } from "react";
import { maiuscula, nomeDoDia, porProjeto, REFEICOES, type DiaNaTela, type Entendida, type Passo, type Refeicoes as Comida } from "../motor/tarefas";
import { pedir } from "../usarCortana";
import type { Fazer } from "../usarDia";

const inteiro = (n: number) => Math.round(n).toLocaleString("pt-BR");
const NUTRIENTES: Record<string, string> = { kcal: "calorias", proteina: "proteína", carboidrato: "carboidrato", gordura: "gordura", fibra: "fibra" };

const NA: Record<string, string> = { colação: "Na", ceia: "Na" };

/** "2 ovos e 1 pão francês": mostra o que entendeu e só grava com o clique. O que não der para entender vai para a conversa. */
function Anotar({ refeicao, desligado, fazer, aoEscrever }: { refeicao: string; desligado: boolean; fazer: Fazer; aoEscrever: (texto: string) => void }) {
  const [texto, setTexto] = useState("");
  const [lida, setLida] = useState<Entendida>();
  const [andando, setAndando] = useState(false);
  const parado = desligado || andando || !texto.trim();
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (parado) return;
    setAndando(true);
    if (lida?.codigo) {
      if (await fazer("refeicao", { codigo: lida.codigo })) setTexto("");
      setLida(undefined);
    } else setLida(await pedir<Entendida>("refeicao", { texto, refeicao }).catch((x: Error) => ({ itens: [], notas: [x.message] })));
    setAndando(false);
  };
  return (
    <form className="anotar" onSubmit={enviar}>
      <div>
        <input value={texto} maxLength={600} disabled={desligado} aria-label={`O que você comeu: ${refeicao}`} placeholder="2 ovos e 1 pão" enterKeyHint="done" onChange={(e) => { setTexto(e.target.value); setLida(undefined); }} />
        <button type="submit" className={lida?.codigo ? "discreto aprovar" : "discreto"} disabled={parado || (lida && !lida.codigo)}>{lida?.codigo ? "Gravar" : "Anotar"}</button>
      </div>
      {lida && (
        <div role="status">
          {lida.itens.length > 0 && <ul>{lida.itens.map((i, n) => <li key={n}>{i}</li>)}</ul>}
          {lida.notas.map((n, i) => <p key={i} className="alerta">{n}</p>)}
          {!lida.codigo && <p className="fraco">Escreva de novo com a quantidade ou <button type="button" onClick={() => aoEscrever(`${NA[refeicao] ?? "No"} ${refeicao} eu comi ${texto}`)}>pergunte na conversa</button>.</p>}
        </div>
      )}
    </form>
  );
}

export function Refeicoes({ comida, dia, hoje, desligado, fazer, aoEscrever }: { comida: Comida; dia: string; hoje: string; desligado: boolean; fazer: Fazer; aoEscrever: (texto: string) => void }) {
  const [escolhida, setEscolhida] = useState<string>();
  const [repetindo, setRepetindo] = useState(false);
  if ("falha" in comida) return <section className="refeicoes"><h3>Refeições</h3><p className="fraco">{comida.falha}</p></section>;
  const ehHoje = dia === hoje;
  const comido = (nome: string) => ehHoje ? comida.hoje.find((r) => r.nome === nome)?.itens ?? [] : [];
  const prato = (nome: string) => comida.planejadas.filter((p) => p.dia === dia && p.nome === nome).map((p) => p.prato).join(", ");
  const planejadas = REFEICOES.filter(([nome]) => prato(nome));
  if (!ehHoje && !planejadas.length) return null;
  const nome = escolhida ?? (ehHoje ? comida.agora : planejadas[0][0]);
  const itens = comido(nome), planejado = prato(nome);
  const anterior = ehHoje && !itens.length ? comida.anteriores?.find((a) => a.nome === nome) : undefined;
  const repetir = async (codigo: string) => { setRepetindo(true); await fazer("refeicao", { codigo }); setRepetindo(false); };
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
      </p>
      {anterior && (
        <p className="igual">
          <span>Igual a {nomeDoDia(anterior.dia, hoje)}: {anterior.itens.join(", ")}<small>{inteiro(anterior.kcal)} kcal</small></span>
          <button type="button" className="discreto" disabled={desligado || repetindo} onClick={() => void repetir(anterior.codigo)}>{repetindo ? "Gravando" : "Repetir"}</button>
        </p>
      )}
      {ehHoje && <Anotar key={nome} refeicao={nome} desligado={desligado} fazer={fazer} aoEscrever={aoEscrever} />}
      {ehHoje && comida.total && <p className="fraco">Hoje, {comida.total.faltam && "pelo menos "}{inteiro(comida.total.kcal)} kcal e {inteiro(comida.total.proteina)} g de proteína.</p>}
      {ehHoje && comida.metas.length > 0 && <p className="fraco">{comida.metas.map((m) => `${maiuscula(NUTRIENTES[m.nutriente] ?? m.nutriente)}: ${m.texto}`).join(". ")}.</p>}
    </section>
  );
}

/** Dois passos por projeto. A cópia é de quando o OpenProject esteve ligado, e a hora dela aparece. */
export function Projetos({ projetos, dia, hoje, planejavel, noPlano, desligado, fazer, aoDividir }: { projetos: DiaNaTela["projetos"]; dia: string; hoje: string; planejavel: boolean; noPlano: Set<number | undefined>; desligado: boolean; fazer: Fazer; aoDividir?: (p: Passo) => void }) {
  const [aberto, setAberto] = useState<number>();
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
                <span><button type="button" className="nome" aria-expanded={aberto === p.numero} onClick={() => setAberto(aberto === p.numero ? undefined : p.numero)}>{p.titulo}</button>{p.prazo && <small className={p.prazo < hoje ? "alerta" : undefined}>{p.prazo < hoje ? `venceu ${nomeDoDia(p.prazo, hoje)}` : `até ${nomeDoDia(p.prazo, hoje)}`}</small>}</span>
                {planejavel && <button type="button" className="discreto" disabled={desligado} title="Uma hora, no primeiro horário livre" onClick={() => void fazer("roteiro", { dia, acao: "incluir", projeto: p.numero, minutos: 60 })}>{dia === hoje ? "Fazer hoje" : "Fazer amanhã"}</button>}
                {aberto === p.numero && <p className="fraco">Grande demais para começar? <button type="button" className="discreto" disabled={!aoDividir} onClick={() => { setAberto(undefined); aoDividir!(p); }}>Dividir em passos</button></p>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

// O PAINEL TAREFAS: o dia em uma tela. O mostrador e o cartão dizem o que fazer agora; a lista
// junta a agenda, o plano, os vencimentos e as tarefas. Cada clique já é a aprovação e vale na
// hora. Nada aqui passa pelo Claude, menos "Montar meu dia".

import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { GOOGLE_AGENDA } from "../configuracao";
import { agoraEDepois, chave, duracao, maisDias, maiuscula, minutos, minutosDe, montarDia, NOITE, nomeDoDia, podeMarcar, porExtenso, porProjeto, quandoVence, sobras, type Bloco, type DiaNaTela, type Momento, type Tarefa, type Vencimento } from "../motor/tarefas";
import type { Cortana } from "../usarCortana";
import { marcaDa, marcaDoVencimento, usarDia, type Fazer } from "../usarDia";
import { EditarTarefa, Esvaziar, Marcar, NovaTarefa } from "./CamposDaTarefa";
import { Projetos, Refeicoes } from "./EmVolta";
import { Mostrador } from "./Mostrador";
import { Sobras } from "./Sobras";

const semFeira = (dia: string) => porExtenso(dia).replace("-feira", "");
/** Abre a Google Agenda no dia: é lá que um compromisso muda. */
const naAgenda = (dia: string) => `${GOOGLE_AGENDA}r/day/${dia.split("-").map(Number).join("/")}`;

type Props = { cortana: Cortana; esfera: ReactNode; estado: ReactNode; aoEscrever: (texto: string) => void; aoFechar: () => void };

export function Tarefas({ cortana, esfera, estado, aoEscrever, aoFechar }: Props) {
  const { dados, roteiros, falha, recusa, agora, fazer, marcas, ocupado, ligada } = usarDia(cortana);
  const [escolhido, setEscolhido] = useState("");
  const [foco, setFoco] = useState<string>(); // o mesmo item, no mostrador e na lista
  const [aberta, setAberta] = useState<string>(); // a linha que está sendo mudada
  const d = useMemo<DiaNaTela>(() => dados ?? { hoje: chave(new Date()), agenda: { compromissos: [] }, tarefas: [] }, [dados]);
  const { hoje } = d, amanha = maisDias(hoje, 1);
  const semana = useMemo(() => Array.from({ length: 7 }, (_, n) => maisDias(hoje, n)).map((dia) => ({ dia, ...montarDia(d, roteiros, dia) })), [d, roteiros, hoje]);
  const montado = semana.find((x) => x.dia === escolhido) ?? semana[0];
  const { dia, roteiro, linha, vencem, lista, repetem, outras, diaTodo, feitas, total } = montado;
  const ehHoje = dia === hoje, planejavel = ehHoje || dia === amanha, minuto = minutosDe(agora), proposta = roteiro?.estado === "proposta";
  const compromissos = linha.filter((m) => m.tipo === "compromisso").length;
  const painel = useRef<HTMLDivElement>(null);
  const escolher = (qual: string) => {
    setEscolhido(qual); setAberta(undefined); setFoco(undefined);
    painel.current!.querySelectorAll(".coluna, .lista").forEach((e) => { e.scrollTop = 0; }); // outro dia, desde o começo
  };
  // À noite, montar o dia de hoje já não serve: o plano que falta é o de amanhã.
  const noite = minuto >= NOITE, alvo = ehHoje && noite ? amanha : dia, temPlano = roteiros.some((r) => r.dia === alvo);
  const pedirPlano = () => void cortana.enviar(temPlano ? `Refaça o plano de ${nomeDoDia(alvo, hoje)} com o que mudou.` : `Me organiza: monte o plano de ${nomeDoDia(alvo, hoje)}.`);
  const sobrou = useMemo(() => sobras(d, roteiros, minuto), [d, roteiros, minuto]);
  const passaram = ehHoje && !noite && !proposta ? linha.filter((m) => m.bloco && !m.feito && (m.conflito || minutos(m.ate!) <= minuto)).length : 0;
  // O que não foi lido nunca pode parecer um dia livre.
  const semVencimentos = d.vencimentos && "falha" in d.vencimentos && d.vencimentos.falha, incompleto = !dados || !!d.agenda.falha || !Array.isArray(d.tarefas) || !!semVencimentos;
  const listaVazia = Array.isArray(d.tarefas) && !d.tarefas.some((t) => !t.feita);
  const vazio = !linha.length && !vencem.length && !lista.length && !repetem.length && !diaTodo.length;
  const noPlano = new Set(roteiro?.blocos.map((b) => b.projeto).filter(Boolean));
  const [projeto] = porProjeto((d.projetos?.tarefas ?? []).filter((p) => !noPlano.has(p.numero)), hoje);
  const vence = vencem.find((v) => !v.resolvido), solta = [...lista, ...repetem].find((t) => !t.feita);
  const primeiro = semana[1].linha.find((m) => !m.feito);
  const sugestao = noite && !sobrou.itens.length ? { titulo: "Nada mais por hoje", de: primeiro ? `Amanhã começa às ${primeiro.de}, com ${primeiro.titulo}.` : "Amanhã ainda não tem nada marcado." }
    : listaVazia && !vence && !projeto ? { titulo: "Sua lista está vazia", de: "Esvazie a cabeça aqui, e eu monto o seu dia." }
    : vence ? { titulo: vence.nome, de: maiuscula(quandoVence(vence, hoje)) + "." } : solta ? { titulo: solta.descricao, de: "É a próxima da sua lista." } : projeto && { titulo: projeto.passos[0].titulo, de: `É o próximo passo de ${projeto.nome}.` };
  const conversando = !ligada || !!cortana.ativa || cortana.conversa.pendentes.some((p) => !p.erro);

  const marcarBloco = (b: Bloco) => (feito: boolean) => void fazer("roteiro", { dia, acao: feito ? "feito" : "desfazer", id: b.id }, [b.id, feito]);
  const marcarTarefa = (t: Tarefa) => (feito: boolean) => void fazer("tarefa", { acao: feito ? "concluir" : "reabrir", numero: t.numero }, [marcaDa(t.numero), feito]);
  const marcar = (m: Momento) => m.bloco ? marcarBloco(m.bloco) : m.tarefa && marcarTarefa(m.tarefa);
  const fechar = (id: string) => () => setAberta((a) => (a === id ? undefined : a)); // outra linha pode já ter sido aberta
  const editor = (t: Tarefa) => <EditarTarefa tarefa={t} hoje={hoje} dia={dia} fazer={fazer} ocupado={ocupado || !ligada} aoFechar={fechar(marcaDa(t.numero))} />;

  type Item = { id: string; hora?: string; marca: ReactNode; titulo: string; nota?: ReactNode; passo?: string; alerta?: string | false; classe?: string; link?: string; editor?: () => ReactNode };
  const item = ({ id, hora, marca, titulo, nota, passo, alerta, classe = "", link, editor }: Item) => (
    <li key={id} id={id} className={`${classe}${foco === id ? " visto" : ""}`} onPointerEnter={() => setFoco(id)} onPointerLeave={() => setFoco(undefined)}>
      <time>{hora}</time>
      {marca}
      <div>
        {link ? <a className="nome" href={link} target="_blank" rel="noopener noreferrer" title="Abrir na Google Agenda">{titulo}</a>
          : editor ? <button type="button" className="nome" aria-expanded={aberta === id} onClick={() => setAberta(aberta === id ? undefined : id)}>{titulo}</button>
          : <span className="nome">{titulo}</span>}
        {nota && <small>{nota}</small>}
        {alerta && <small className="alerta">{alerta}</small>}
        {passo && <p className="passo">Comece por: {passo}</p>}
        {aberta === id && editor?.()}
      </div>
    </li>
  );
  const momento = (m: Momento) => {
    const fim = minutos(m.ate ?? m.de), passou = ehHoje && fim <= minuto, corre = ehHoje && !!m.ate && !passou && minutos(m.de) <= minuto;
    const aoMarcar = marcar(m), { bloco, tarefa } = m;
    return item({
      id: m.id, hora: m.de, titulo: m.titulo, passo: m.feito || corre ? undefined : m.passo, // o de agora está no cartão
      marca: !aoMarcar ? <i className="ponto agenda" /> : proposta && bloco ? <i className="ponto proposto" />
        : <Marcar feito={m.feito} nome={m.titulo} aoMudar={aoMarcar} desligado={!ligada || m.id in marcas || (!!tarefa && !podeMarcar(tarefa, dia, hoje))} />,
      nota: tarefa?.repete ? <>{tarefa.repete}<Vezes tarefa={tarefa} /></> : [m.ate && `até ${m.ate}`, m.lugar, m.livre && "não ocupa o horário"].filter(Boolean).join(", "),
      alerta: m.conflito ? "um compromisso entrou neste horário" : passou && !!aoMarcar && !m.feito && !proposta && "passou da hora",
      classe: [m.feito ? "feito" : passou && !aoMarcar && "passou", corre && "corre"].filter(Boolean).join(" "),
      link: m.tipo === "compromisso" ? naAgenda(dia) : undefined,
      editor: bloco && !bloco.feito ? () => <MudarBloco bloco={bloco} dia={dia} fazer={fazer} ocupado={ocupado || !ligada} aoFechar={fechar(bloco.id)} /> : tarefa && (() => editor(tarefa)),
    });
  };
  const daLista = (t: Tarefa) => item({
    id: marcaDa(t.numero), titulo: t.descricao, classe: t.feita ? "feito" : "", editor: () => editor(t),
    marca: <Marcar feito={t.feita} nome={t.descricao} aoMudar={marcarTarefa(t)} desligado={!ligada || marcaDa(t.numero) in marcas || !podeMarcar(t, dia, hoje)} />,
    alerta: !t.feita && !t.repete && !!t.prazo && t.prazo < hoje && `atrasada, era ${nomeDoDia(t.prazo, hoje)}`,
    nota: t.repete ? <>{t.repete}<Vezes tarefa={t} /></> : t.prazo && t.prazo >= hoje && t.prazo !== dia && nomeDoDia(t.prazo, hoje),
  });
  const doVencimento = (v: Vencimento) => {
    const id = marcaDoVencimento(v), quando = quandoVence(v, hoje), atrasado = !v.resolvido && v.data < hoje;
    return item({
      id, titulo: v.nome, classe: v.resolvido ? "feito" : "", alerta: atrasado && quando, nota: [!atrasado && quando, v.repete].filter(Boolean).join(", "),
      marca: <Marcar feito={v.resolvido} nome={v.nome} desligado={!ligada || id in marcas} aoMudar={(feito) => void fazer("vencimento", { acao: feito ? "resolver" : "reabrir", numero: v.numero, data: v.data }, [id, feito])} />,
    });
  };
  const seguinte = linha.findIndex((m) => minutos(m.de) > minuto);
  const antes = seguinte < 0 ? linha.length : seguinte;

  return (
    <section className="tarefas" aria-label="Tarefas">
      <div className="painel" ref={painel}>
        <header>
          <h2>{ehHoje ? "Hoje" : dia === amanha ? "Amanhã" : maiuscula(semFeira(dia).split(",")[0])}<small>{planejavel ? semFeira(dia) : semFeira(dia).split(", ")[1]}</small></h2>
          <div>
            <nav aria-label="Dias">
              {semana.map((x) => {
                const fazerNele = x.vencem.length + x.lista.length + x.repetem.length + x.linha.filter((m) => m.tipo !== "compromisso").length;
                return (
                  <button key={x.dia} type="button" aria-pressed={x.dia === dia} aria-label={porExtenso(x.dia)} onClick={() => escolher(x.dia)}>
                    <span>{porExtenso(x.dia).slice(0, 3)}</span><b>{Number(x.dia.slice(8))}</b>
                    <i aria-hidden="true">{x.linha.length + x.diaTodo.length > 0 && x.linha.some((m) => m.tipo === "compromisso") && <em className="agenda" />}{fazerNele > 0 && <em className="fazer" />}</i>
                  </button>
                );
              })}
            </nav>
            <button type="button" className="discreto" onClick={aoFechar}>Fechar</button>
          </div>
        </header>

        {cortana.conversa.pedidos.length > 0 && <p className="espera">Há um pedido esperando a sua aprovação na conversa. <button type="button" className="discreto" onClick={aoFechar}>Ver</button></p>}

        <div className="coluna">
          <div className="sol">
            <Mostrador linha={linha} proposta={proposta} minuto={ehHoje ? minuto : undefined} foco={foco} aoFocar={setFoco}
              aoEscolher={(id) => document.getElementById(id)?.scrollIntoView({ block: "center", behavior: "smooth" })}
              grande={ehHoje ? agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : `${dia.slice(8)}/${dia.slice(5, 7)}`}
              pequeno={total ? feitas === total ? ehHoje && noite ? "dia fechado" : "tudo feito" : `${feitas} de ${total} feitas` : compromissos ? `${compromissos} na agenda` : incompleto ? "" : "nada marcado"}
              rotulo={`${maiuscula(nomeDoDia(dia, hoje))}: ${compromissos} na agenda, ${feitas} de ${total} feitas.`}>{esfera}</Mostrador>
            <div className="estado">{estado}</div>
            {dados && <Cartao linha={linha.filter((m) => !proposta || !m.bloco)} sugestao={sugestao} incompleto={incompleto} vazio={vazio} minuto={ehHoje ? minuto : undefined} marcar={marcar} desligado={!ligada} />}
            {dados && planejavel && !proposta && (alvo === dia || !temPlano) && !(listaVazia && !projeto) && <button type="button" className={temPlano ? "discreto montar" : "discreto aprovar montar"} disabled={conversando} onClick={pedirPlano}>{temPlano ? "Refazer o plano" : alvo === dia ? "Montar meu dia" : "Montar o dia de amanhã"}</button>}
          </div>
          <div className="em-volta">
            {d.refeicoes && <Refeicoes key={dia} comida={d.refeicoes} dia={dia} hoje={hoje} desligado={!ligada} fazer={fazer} aoEscrever={aoEscrever} />}
            {dados && <Projetos projetos={d.projetos} dia={dia} hoje={hoje} planejavel={planejavel} noPlano={noPlano} desligado={ocupado || !ligada} fazer={fazer}
              aoDividir={conversando ? undefined : (p) => void cortana.enviar(`Divida "${p.titulo}" (#${p.numero}, do projeto ${p.projeto}) em passos pequenos, de até 1 hora cada.`)} />}
          </div>
        </div>

        <div className="lista">
          <NovaTarefa key={dia} dia={dia} hoje={hoje} agora={agora} fazer={fazer} desligada={!ligada} />
          {(recusa ?? falha) && <p className="alerta" role="alert">{recusa ?? falha}</p>}
          {!dados && !falha && <p className="fraco">Lendo o seu dia.</p>}

          {proposta && (
            <section className="proposta" aria-label="Proposta de plano">
              <p><b>Proposta para {nomeDoDia(dia, hoje)}</b>{roteiro.foco && <> {roteiro.foco}</>}</p>
              <small>Toque em um item para mover ou tirar.{roteiro.substitui && " Aprovar troca o plano que já existe."}</small>
              <div className="acoes">
                <button type="button" className="discreto aprovar" disabled={ocupado || !ligada} onClick={() => void fazer("roteiro", { dia, acao: "aprovar" })}>Aprovar</button>
                <button type="button" className="discreto" disabled={ocupado || !ligada} onClick={() => void fazer("roteiro", { dia, acao: "descartar" })}>Descartar</button>
              </div>
            </section>
          )}

          {ehHoje && <Sobras {...sobrou} hoje={hoje} desligado={ocupado || !ligada} fazer={fazer} />}
          {(d.agenda.falha ?? d.agenda.aviso) && <p className="alerta">{d.agenda.falha ?? d.agenda.aviso}</p>}
          {diaTodo.length > 0 && <p className="dia-todo">O dia todo: {diaTodo.join(", ")}</p>}
          {linha.length > 0 && (
            <section>
              <h3>Horários<small className="legenda"><i className="ponto agenda" />agenda<i className="ponto fazer" />a fazer</small></h3>
              {!proposta && roteiro?.foco && <p className="foco">{roteiro.foco}</p>}
              {passaram > 0 && <p className="passaram">{passaram === 1 ? "1 item do plano perdeu a hora." : `${passaram} itens do plano perderam a hora.`}<button type="button" className="discreto" disabled={ocupado || !ligada} onClick={() => void fazer("roteiro", { dia, acao: "reajustar" })}>Encaixar no resto do dia</button></p>}
              <ol className="linha">
                {linha.slice(0, ehHoje ? antes : undefined).map(momento)}
                {ehHoje && <li className="agora" aria-hidden="true"><time>{agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time><i /></li>}
                {ehHoje && linha.slice(antes).map(momento)}
              </ol>
              {!!roteiro?.fora.length && <details><summary>Não coube: {roteiro.fora.length}</summary><ul className="fora">{roteiro.fora.map((f) => <li key={f.titulo}>{f.titulo}<small>{f.motivo}</small></li>)}</ul></details>}
            </section>
          )}

          {"falha" in d.tarefas && <p className="alerta">A lista de tarefas não foi lida: {d.tarefas.falha}</p>}
          {semVencimentos && <p className="alerta">Os vencimentos não foram lidos: {semVencimentos}</p>}
          {vencem.length + lista.length > 0 && <section><h3>Para {nomeDoDia(dia, hoje)}</h3><ul className="linha">{vencem.map(doVencimento)}{lista.map(daLista)}</ul></section>}
          {repetem.length > 0 && <section><h3>Rotina</h3><ul className="linha">{repetem.map(daLista)}</ul></section>}
          {!incompleto && vazio && !listaVazia && <p className="vazio">Nada marcado para {nomeDoDia(dia, hoje)}.<br />Escreva uma tarefa acima{planejavel && " ou peça para eu montar o seu dia"}.</p>}
          {outras.length > 0 && <details><summary>Outras tarefas: {outras.length}</summary><ul className="linha">{outras.map(daLista)}</ul></details>}
          {ehHoje && Array.isArray(dados?.tarefas) && <Esvaziar vazia={listaVazia} desligado={conversando} aoMandar={(texto) => void cortana.enviar(texto)} />}
        </div>
      </div>
    </section>
  );
}

/** As últimas 7 vezes de uma tarefa que se repete. */
function Vezes({ tarefa }: { tarefa: Tarefa }) {
  const { ultimas } = tarefa, feitas = ultimas.filter((u) => u.feita).length;
  if (!ultimas.length) return null;
  return <span className="vezes" role="img" aria-label={`Feita ${feitas} das últimas ${ultimas.length} vezes`} title={`Feita ${feitas} das últimas ${ultimas.length} vezes`}>{ultimas.map((u) => <i key={u.dia} className={u.feita ? "feita" : undefined} />)}</span>;
}

type Cartao = { linha: Momento[]; sugestao?: { titulo: string; de: string }; incompleto: boolean; vazio: boolean; minuto?: number; marcar: (m: Momento) => ((feito: boolean) => void) | undefined; desligado: boolean };

/** A resposta curta para "o que eu faço agora?". Fora de hoje, por onde o dia começa. */
function Cartao({ linha, sugestao, incompleto, vazio, minuto, marcar, desligado }: Cartao) {
  const { agora, depois } = agoraEDepois(linha, minuto ?? -1);
  if (minuto === undefined) return depois ? <dl className="cartao"><dt>Começa com<small>às {depois.de}</small></dt><dd><b>{depois.titulo}</b>{depois.lugar && <p>{depois.lugar}</p>}</dd></dl> : null;
  const feito = agora && marcar(agora), folga = depois && !incompleto ? duracao(minutos(depois.de) - minuto) : "";
  if (!agora && !depois && !sugestao && incompleto) return null;
  return (
    <dl className="cartao">
      {agora ? (
        <>
          <dt>Agora<small>até {agora.ate}, faltam {duracao(minutos(agora.ate!) - minuto)}</small></dt>
          <dd><b>{agora.titulo}</b>{(agora.passo || agora.lugar) && <p>{agora.passo ? `Comece por: ${agora.passo}` : agora.lugar}</p>}{feito && <button type="button" className="discreto" disabled={desligado} onClick={() => feito(true)}>Feito</button>}</dd>
        </>
      ) : (sugestao || !incompleto) && (
        <>
          <dt>Agora{folga && <small>livre por {folga}</small>}</dt>
          <dd><b>{sugestao?.titulo ?? (depois ? `Livre até ${depois.de}` : vazio ? "O dia está livre" : "Nada mais por hoje")}</b>{sugestao && <p>{sugestao.de}</p>}</dd>
        </>
      )}
      {depois && <><dt>Depois<small>às {depois.de}</small></dt><dd>{depois.titulo}{depois.lugar && <small>{depois.lugar}</small>}</dd></>}
    </dl>
  );
}

function MudarBloco({ bloco, dia, fazer, ocupado, aoFechar }: { bloco: Bloco; dia: string; fazer: Fazer; ocupado: boolean; aoFechar: () => void }) {
  const [de, setDe] = useState(bloco.de);
  const agir = async (corpo: object) => { if (await fazer("roteiro", { dia, id: bloco.id, ...corpo })) aoFechar(); };
  const mover = (e: FormEvent) => { e.preventDefault(); if (!ocupado && de && de !== bloco.de) void agir({ acao: "mover", de }); };
  return (
    <form className="edicao" onSubmit={mover} onKeyDown={(e) => { if (e.key === "Escape") aoFechar(); }}>
      <label><span>Começar às</span><input type="time" value={de} onChange={(e) => setDe(e.target.value)} /></label>
      <div className="acoes">
        <button type="submit" className="discreto aprovar" disabled={ocupado || !de || de === bloco.de}>Mover</button>
        <button type="button" className="discreto" disabled={ocupado} onClick={() => void agir({ acao: "tirar" })}>Tirar do plano</button>
        <button type="button" className="discreto" onClick={aoFechar}>Cancelar</button>
      </div>
    </form>
  );
}

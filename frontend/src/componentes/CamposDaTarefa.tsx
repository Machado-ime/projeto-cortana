// Escrever e mudar uma tarefa, no painel Tarefas. O que a frase disse aparece antes de guardar.

import { useState, type FormEvent } from "react";
import { lerFrase, maisDias, nomeDoDia, type Parte, type Tarefa } from "../motor/tarefas";
import type { Fazer } from "../usarDia";

const SEMANA = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

export function Marcar({ feito, nome, aoMudar, desligado }: { feito: boolean; nome: string; aoMudar: (feito: boolean) => void; desligado?: boolean }) {
  return (
    <button type="button" className="marcar" role="checkbox" aria-checked={feito} aria-label={nome} disabled={desligado} onClick={() => aoMudar(!feito)}>
      <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 9.300l2.800 2.800L13 6.500" /></svg>
    </button>
  );
}

/** "dentista sexta 14h": o dia, a hora e a repetição saem do fim da frase, e cada um pode ser devolvido ao texto. */
export function NovaTarefa({ dia, hoje, agora, fazer, desligada }: { dia: string; hoje: string; agora: Date; fazer: Fazer; desligada: boolean }) {
  const [texto, setTexto] = useState("");
  const [ignorar, setIgnorar] = useState<Parte[]>([]);
  const [semPrazo, setSemPrazo] = useState(false);
  const [dito, setDito] = useState(""); // para onde foi a última
  const f = lerFrase(texto, dia, agora, ignorar);
  const prazo = semPrazo && !f.lido.length ? null : f.dia;
  const limpar = () => { setTexto(""); setIgnorar([]); setSemPrazo(false); };

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.descricao || desligada) return;
    // O campo fica livre na hora: dá para escrever a próxima enquanto esta é guardada.
    limpar();
    setDito("");
    const valeu = await fazer("tarefa", { acao: "adicionar", descricao: f.descricao, prazo, lembrete: f.hora ? `${f.dia}T${f.hora}` : null, repete: f.repete });
    if (valeu) return setDito(prazo === dia ? "" : prazo ? `Guardada para ${nomeDoDia(prazo, hoje)}.` : "Guardada em Outras tarefas.");
    setTexto((novo) => novo || texto);
    setDito(`Não guardei: ${texto}`);
  };
  const ficha = (nome: string, tirar: () => void, aviso: string) => <button key={nome} type="button" className="ficha" aria-label={`${nome}. ${aviso}`} title={aviso} onClick={tirar}>{nome}<i aria-hidden="true">×</i></button>;
  const devolver = (parte: Parte) => () => setIgnorar([...ignorar, parte]);
  return (
    <form className="nova" onSubmit={guardar} onKeyDown={(e) => { if (e.key === "Escape") limpar(); }}>
      <div>
        <input value={texto} maxLength={300} disabled={desligada} aria-label="Nova tarefa" placeholder="Nova tarefa. Ex.: dentista sexta 14h" enterKeyHint="done"
          onChange={(e) => { setTexto(e.target.value); if (!e.target.value.trim()) limpar(); }} />
        <button type="submit" disabled={!f.descricao || desligada}>Guardar</button>
      </div>
      {f.descricao ? (
        <p className="fichas">
          {prazo === null ? ficha("sem prazo", () => setSemPrazo(false), "Voltar a pôr o dia")
            : ficha(f.repete ? `a partir de ${nomeDoDia(f.dia!, hoje)}` : `para ${nomeDoDia(f.dia!, hoje)}`, f.lido.includes("dia") ? devolver("dia") : () => setSemPrazo(true), f.lido.includes("dia") ? "Isso faz parte do texto" : "Deixar sem prazo")}
          {f.hora && ficha(`avisa às ${f.hora}`, devolver("hora"), "Isso faz parte do texto")}
          {f.repete && ficha(`repete: ${f.repete}`, devolver("repete"), "Isso faz parte do texto")}
        </p>
      ) : dito && <p className="fichas" role="status">{dito}</p>}
    </form>
  );
}

/** Tudo o que ele tem para fazer, sem ordem, vai para a Cortana separar. Já nasce aberto quando a lista está vazia. */
export function Esvaziar({ vazia, desligado, aoMandar }: { vazia: boolean; desligado: boolean; aoMandar: (texto: string) => void }) {
  const [texto, setTexto] = useState("");
  const mandar = (e: FormEvent) => { e.preventDefault(); aoMandar(`Quero esvaziar a cabeça. Organize isto para mim:\n\n${texto.trim()}`); setTexto(""); };
  return (
    <details className="esvaziar" open={vazia}>
      <summary>Esvaziar a cabeça</summary>
      <form onSubmit={mandar}>
        <p>Escreva tudo o que você tem para fazer, misturado e sem ordem. Eu separo em tarefas, rotina e contas, e você aprova de uma vez.</p>
        <textarea rows={5} maxLength={5000} value={texto} aria-label="Tudo o que você tem para fazer" placeholder="Provas e entregas, o próximo passo de cada projeto, contas, casa, treino, alguém esperando uma resposta" onChange={(e) => setTexto(e.target.value)} />
        <button type="submit" className="discreto aprovar" disabled={desligado || !texto.trim()}>Organizar para mim</button>
        <small>Prefere falar? Diga na conversa: “quero esvaziar a cabeça”.</small>
      </form>
    </details>
  );
}

type Edicao = { tarefa: Tarefa; hoje: string; dia: string; fazer: Fazer; ocupado: boolean; aoFechar: () => void };

/** Muda só o que foi mexido. "Achar um horário" põe a tarefa no plano, no primeiro espaço livre do dia aberto. */
export function EditarTarefa({ tarefa: t, hoje, dia, fazer, ocupado, aoFechar }: Edicao) {
  const [descricao, setDescricao] = useState(t.descricao);
  const [prazo, setPrazo] = useState(t.prazo ?? "");
  const [lembrete, setLembrete] = useState(t.lembrete?.slice(0, 16) ?? "");
  const [dias, setDias] = useState(t.dias ?? []);
  const [apagar, setApagar] = useState(false);
  const amanha = maisDias(hoje, 1);
  const mudouDias = [...dias].sort().join() !== [...(t.dias ?? [])].sort().join();
  const mudancas = {
    ...(descricao.trim() !== t.descricao && { descricao: descricao.trim() }),
    ...(prazo !== (t.prazo ?? "") && { prazo: prazo || null }),
    ...(lembrete !== (t.lembrete?.slice(0, 16) ?? "") && { lembrete: lembrete || null }),
    ...(mudouDias && { repete: dias.length ? [...dias].sort().map((n) => SEMANA[n]).join(", ") : "não" }),
  };
  const pedir = async (caminho: "tarefa" | "roteiro", corpo: object) => { if (await fazer(caminho, corpo)) aoFechar(); };
  const salvar = (e: FormEvent) => { e.preventDefault(); if (descricao.trim() && !ocupado) void pedir("tarefa", { acao: "editar", numero: t.numero, ...mudancas }); };
  const opcao = (nome: string, valor: string) => <button type="button" className="discreto" aria-pressed={prazo === valor} onClick={() => setPrazo(valor)}>{nome}</button>;
  return (
    <form className="edicao" onSubmit={salvar} onKeyDown={(e) => { if (e.key === "Escape") aoFechar(); }}>
      <input value={descricao} maxLength={300} aria-label="Tarefa" onChange={(e) => setDescricao(e.target.value)} />
      {!t.repete && (
        <div role="group" aria-label="Prazo"><span>Prazo</span>{opcao("Hoje", hoje)}{opcao("Amanhã", amanha)}{opcao("Sem prazo", "")}
          <input type="date" value={prazo} aria-label="Outro dia" onChange={(e) => setPrazo(e.target.value)} /></div>
      )}
      {/* A que se repete guarda só a hora: o dia anda sozinho. */}
      <label><span>Avisar</span>{t.repete
        ? <input type="time" value={lembrete.slice(11)} onChange={(e) => setLembrete(e.target.value && `${t.prazo}T${e.target.value}`)} />
        : <input type="datetime-local" value={lembrete} onChange={(e) => setLembrete(e.target.value)} />}</label>
      <div role="group" aria-label="Repetir"><span>Repetir</span>
        {SEMANA.map((nome, n) => <button key={nome} type="button" className="discreto letra" aria-pressed={dias.includes(n)} aria-label={nome} title={nome} onClick={() => setDias(dias.includes(n) ? dias.filter((x) => x !== n) : [...dias, n])}>{nome[0].toUpperCase()}</button>)}
        {t.repete && !t.dias && !dias.length && <small>{t.repete}</small>}</div>
      {!t.repete && !t.feita && (dia === hoje || dia === amanha) && (
        <div role="group" aria-label="Achar um horário no dia"><span>Achar horário</span>
          {[30, 60, 120].map((minutos) => <button key={minutos} type="button" className="discreto" disabled={ocupado} onClick={() => void pedir("roteiro", { dia, acao: "incluir", tarefa: t.numero, minutos })}>{minutos === 30 ? "30 min" : `${minutos / 60} h`}</button>)}</div>
      )}
      <div className="acoes">
        <button type="submit" className="discreto aprovar" disabled={ocupado || !descricao.trim() || !Object.keys(mudancas).length}>Salvar</button>
        <button type="button" className="discreto" onClick={aoFechar}>Cancelar</button>
        <button type="button" className="discreto apagar" disabled={ocupado} onBlur={() => setApagar(false)} onClick={() => apagar ? void pedir("tarefa", { acao: "apagar", numero: t.numero }) : setApagar(true)}>{apagar ? "Apagar mesmo" : "Apagar"}</button>
      </div>
    </form>
  );
}

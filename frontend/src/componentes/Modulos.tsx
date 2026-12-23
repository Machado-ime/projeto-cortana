import { useState, type ReactNode } from "react";
import { MEAL_PLANNER, OPENPROJECT } from "../configuracao";
import type { Cortana } from "../usarCortana";

export type NomeModulo = "agenda" | "tarefas" | "projetos" | "arquivos" | "sistema" | "configuracoes";
type Modulo = { nome: string; situacao: string; futuro?: string; icone: ReactNode };

export const MODULOS: Record<NomeModulo, Modulo> = {
  agenda: { nome: "Agenda", situacao: "Pela conversa", futuro: "Pergunte na conversa, por exemplo: \"o que tenho esta semana?\". O painel próprio ainda não existe.", icone: <><rect x="2" y="3.5" width="14" height="12" rx="1" /><path d="M2 7.5h14M6 1.5v4M12 1.5v4" /></> },
  tarefas: { nome: "Tarefas", situacao: "Pela conversa", futuro: "Pergunte na conversa, por exemplo: \"quais são minhas tarefas?\". O painel próprio ainda não existe.", icone: <path d="M2 5l2 2 3-4M2 12l2 2 3-4M10 5h6M10 12.500h6" /> },
  projetos: { nome: "Projetos", situacao: "OpenProject", icone: <path d="M9 1.500l6.500 3.700v7.600L9 16.500l-6.500-3.700V5.200zM2.500 5.200L9 9l6.500-3.800M9 9v7.500" /> },
  arquivos: { nome: "Arquivos", situacao: "Não conectado", futuro: "Vai abrir só as pastas que você autorizar. Ainda não está conectado.", icone: <path d="M2 14.500v-11h5l2 2h7v9z" /> },
  sistema: { nome: "Sistema", situacao: "Conexão", icone: <path d="M1.500 9.500h3l2-5.500 4 10 2-4.500h4" /> },
  configuracoes: { nome: "Configurações", situacao: "Conversa", icone: <><path d="M2 5h8M14 5h2M2 13h2M8 13h8" /><circle cx="12" cy="5" r="2" /><circle cx="6" cy="13" r="2" /></> },
};

export function Atalhos({ aberto, aoAbrir }: { aberto?: NomeModulo; aoAbrir: (m?: NomeModulo) => void }) {
  return (
    <nav className="atalhos" aria-label="Módulos">
      {(Object.keys(MODULOS) as NomeModulo[]).map((id) => {
        const m = MODULOS[id];
        return (
          <button key={id} type="button" aria-expanded={aberto === id} className={m.futuro ? "modulo futuro" : "modulo"} onClick={() => aoAbrir(aberto === id ? undefined : id)}>
            <svg viewBox="0 0 18 18" aria-hidden="true">{m.icone}</svg>
            <span>{m.nome}<small>{m.situacao}</small></span>
          </button>
        );
      })}
      <a className="modulo" href={MEAL_PLANNER} target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 1.500v5a2 2 0 0 0 4 0v-5M7 1.500v15M13 16.500v-6M13 10.500c-2 0-2.500-2-2.500-4.500s1-4.500 2.500-4.500z" /></svg>
        <span>Nutrição<small>Abre em nova aba</small></span>
      </a>
    </nav>
  );
}

/** O OpenProject fica desligado para poupar memória; daqui ele liga, abre e desliga. */
function Projetos({ cortana }: { cortana: Cortana }) {
  const [mudando, setMudando] = useState(false);
  const situacao = cortana.conversa.openproject ?? "ausente";
  const mudar = async (acao: "ligar" | "desligar") => { setMudando(true); await cortana.openproject(acao); setMudando(false); };
  const parado = mudando || cortana.conexao !== "conectada";
  return (
    <>
      <p role="status">{{
        ausente: "O OpenProject não está instalado neste computador.",
        desligado: "O OpenProject está desligado, para poupar memória. Ligar leva cerca de dois minutos.",
        ligando: "Ligando o OpenProject. Leva cerca de dois minutos.",
        ligado: "O OpenProject está ligado. Desligue quando terminar, para liberar memória.",
      }[situacao]}</p>
      {situacao !== "ausente" && (
        <div className="acoes">
          {situacao === "desligado" && <button type="button" className="discreto aprovar" disabled={parado} onClick={() => void mudar("ligar")}>{mudando ? "Ligando" : "Ligar"}</button>}
          {situacao === "ligado" && <a className="discreto aprovar" href={OPENPROJECT} target="_blank" rel="noopener noreferrer">Abrir o OpenProject</a>}
          {situacao !== "desligado" && <button type="button" className="discreto" disabled={parado} onClick={() => void mudar("desligar")}>{mudando ? "Desligando" : "Desligar"}</button>}
        </div>
      )}
      {cortana.falha && <p role="alert">{cortana.falha}</p>}
    </>
  );
}

export function Detalhe({ modulo, cortana, aoFechar }: { modulo: NomeModulo; cortana: Cortana; aoFechar: () => void }) {
  const [confirmar, setConfirmar] = useState(false);
  const { conexao, conversa, ativa } = cortana;
  const m = MODULOS[modulo];
  const conectada = conexao === "conectada";
  return (
    <section className="detalhe" aria-label={m.nome}>
      <header><h2>{m.nome}</h2><button type="button" className="discreto" onClick={aoFechar}>Fechar</button></header>
      {m.futuro && <p>{m.futuro}</p>}
      {modulo === "projetos" && <Projetos cortana={cortana} />}
      {modulo === "sistema" && (
        <dl>
          <dt>Motor</dt><dd>{conectada ? "no ar, neste computador" : "sem conexão"}</dd>
          <dt>Modelo</dt><dd>{conversa.modelo || "desconhecido"}</dd>
          <dt>Conta</dt><dd>login do seu plano do Claude</dd>
          <dt>Mudanças</dt><dd>só com o seu clique em Aprovar</dd>
        </dl>
      )}
      {modulo === "configuracoes" && (
        <>
          <p>Começar uma conversa nova limpa esta tela. A atual fica guardada neste computador, e a memória do seu perfil não muda.</p>
          {confirmar
            ? <div className="acoes"><button type="button" className="discreto" onClick={() => { void cortana.novaConversa(); aoFechar(); }}>Sim, começar</button><button type="button" className="discreto" onClick={() => setConfirmar(false)}>Cancelar</button></div>
            : <button type="button" className="discreto" disabled={!conectada || !!ativa} onClick={() => setConfirmar(true)}>Nova conversa</button>}
        </>
      )}
    </section>
  );
}

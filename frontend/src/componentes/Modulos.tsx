import { useEffect, useState, type ReactNode } from "react";
import { DE_FORA, GOOGLE_AGENDA, MEAL_PLANNER, OPENPROJECT } from "../configuracao";
import type { Cortana } from "../usarCortana";
import { Aparelhos } from "./Aparelhos";
import { ConversasAnteriores } from "./Conversas";
import { Sistema } from "./Sistema";

export type NomeModulo = "projetos" | "tarefas" | "sistema" | "configuracoes";
type Modulo = { nome: string; situacao: string; icone: ReactNode };

export const MODULOS: Record<NomeModulo, Modulo> = {
  projetos: { nome: "Projetos", situacao: "OpenProject", icone: <path d="M9 1.500l6.500 3.700v7.600L9 16.500l-6.500-3.700V5.200zM2.500 5.200L9 9l6.500-3.800M9 9v7.500" /> },
  tarefas: { nome: "Tarefas", situacao: "O seu dia", icone: <path d="M2 5l2 2 3-4M2 12l2 2 3-4M10 5h6M10 12.500h6" /> },
  sistema: { nome: "Sistema", situacao: "Este computador", icone: <path d="M1.500 9.500h3l2-5.500 4 10 2-4.500h4" /> },
  configuracoes: { nome: "Configurações", situacao: "Conversa", icone: <><path d="M2 5h8M14 5h2M2 13h2M8 13h8" /><circle cx="12" cy="5" r="2" /><circle cx="6" cy="13" r="2" /></> },
};

/** Atalho que só abre outra página. */
function Porta({ nome, situacao, endereco, children }: { nome: string; situacao: string; endereco: string; children: ReactNode }) {
  return (
    <a className="modulo" href={endereco} target="_blank" rel="noopener noreferrer">
      <svg viewBox="0 0 18 18" aria-hidden="true">{children}</svg>
      <span>{nome}<small>{situacao}</small></span>
    </a>
  );
}

export function Atalhos({ aberto, aoAbrir }: { aberto?: NomeModulo; aoAbrir: (m?: NomeModulo) => void }) {
  const atalho = (id: NomeModulo) => {
    const m = MODULOS[id];
    return (
      <button type="button" aria-expanded={aberto === id} className="modulo" onClick={() => aoAbrir(aberto === id ? undefined : id)}>
        <svg viewBox="0 0 18 18" aria-hidden="true">{m.icone}</svg>
        <span>{m.nome}<small>{m.situacao}</small></span>
      </button>
    );
  };
  return (
    <nav className="atalhos" aria-label="Módulos">
      {/* Projetos e Nutrição são outras páginas, que só abrem no computador. */}
      {!DE_FORA && atalho("projetos")}
      <Porta nome="Agenda" situacao="Google Agenda" endereco={GOOGLE_AGENDA}><rect x="2" y="3.5" width="14" height="12" rx="1" /><path d="M2 7.5h14M6 1.5v4M12 1.5v4" /></Porta>
      {atalho("tarefas")}
      {atalho("sistema")}
      {atalho("configuracoes")}
      {!DE_FORA && <Porta nome="Nutrição" situacao="Abre em nova aba" endereco={MEAL_PLANNER}><path d="M5 1.500v5a2 2 0 0 0 4 0v-5M7 1.500v15M13 16.500v-6M13 10.500c-2 0-2.500-2-2.500-4.500s1-4.500 2.500-4.500z" /></Porta>}
    </nav>
  );
}

/** O OpenProject fica desligado para poupar memória; daqui ele liga, abre e desliga. */
function Projetos({ cortana }: { cortana: Cortana }) {
  const [mudando, setMudando] = useState(false);
  const { openproject: situacao = "ausente", openprojectSemUso: semUso } = cortana.conversa;
  const mudar = async (acao: "ligar" | "desligar") => { setMudando(true); await cortana.openproject(acao); setMudando(false); };
  const parado = mudando || cortana.conexao !== "conectada";
  return (
    <>
      <p role="status">{{
        ausente: "O OpenProject não está instalado neste computador.",
        desligado: `${semUso ? `Desliguei o OpenProject às ${new Date(semUso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}, depois de 1 hora sem uso` : "O OpenProject está desligado, para poupar memória"}. Ligar leva cerca de dois minutos.`,
        ligando: "Ligando o OpenProject. Leva cerca de dois minutos.",
        ligado: "O OpenProject está ligado. Depois de 1 hora sem uso, eu desligo sozinha, para liberar memória.",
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

/** O painel Tarefas é grande demais para esta caixa: ocupa o centro da tela (Tarefas.tsx). */
export function Detalhe({ modulo, cortana, aoFechar }: { modulo: NomeModulo; cortana: Cortana; aoFechar: () => void }) {
  const { conexao, ativa } = cortana;
  const m = MODULOS[modulo];
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape" && !(e.target as HTMLInputElement).value) aoFechar(); };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [aoFechar]);
  const conectada = conexao === "conectada";
  return (
    <section className="detalhe" aria-label={m.nome}>
      <header><h2>{m.nome}</h2><button type="button" className="discreto" onClick={aoFechar}>Fechar</button></header>
      {modulo === "projetos" && <Projetos cortana={cortana} />}
      {modulo === "sistema" && <Sistema cortana={cortana} />}
      {modulo === "configuracoes" && (
        <>
          <p>Uma conversa nova limpa esta tela. A atual vai para a lista abaixo, e a memória do seu perfil não muda.</p>
          <button type="button" className="discreto" disabled={!conectada || !!ativa} onClick={() => { void cortana.novaConversa(); aoFechar(); }}>Nova conversa</button>
          <ConversasAnteriores cortana={cortana} aoAbrir={aoFechar} />
          {DE_FORA ? <p><button type="button" className="discreto" disabled={!conectada} onClick={() => void cortana.sair()}>Sair deste aparelho</button></p> : <Aparelhos />}
        </>
      )}
    </section>
  );
}

import { useState, type ReactNode } from "react";
import { CONTROL_UI, GATEWAY, SESSAO } from "../configuracao";
import type { Cortana } from "../usarCortana";

export type NomeModulo = "agenda" | "tarefas" | "projetos" | "arquivos" | "sistema" | "configuracoes";
type Modulo = { nome: string; situacao: string; futuro?: string; icone: ReactNode };

export const MODULOS: Record<NomeModulo, Modulo> = {
  agenda: { nome: "Agenda", situacao: "Não conectado", futuro: "Vai mostrar seus compromissos da Google Agenda.", icone: <><rect x="2" y="3.5" width="14" height="12" rx="1" /><path d="M2 7.5h14M6 1.5v4M12 1.5v4" /></> },
  tarefas: { nome: "Tarefas", situacao: "Não conectado", futuro: "Vai mostrar os prazos e as pendências da sua lista de tarefas.", icone: <path d="M2 5l2 2 3-4M2 12l2 2 3-4M10 5h6M10 12.500h6" /> },
  projetos: { nome: "Projetos", situacao: "Não conectado", futuro: "Vai reunir o andamento dos seus projetos.", icone: <path d="M9 1.500l6.500 3.700v7.600L9 16.500l-6.500-3.700V5.200zM2.500 5.200L9 9l6.500-3.800M9 9v7.500" /> },
  arquivos: { nome: "Arquivos", situacao: "Não conectado", futuro: "Vai abrir só as pastas que você autorizar.", icone: <path d="M2 14.500v-11h5l2 2h7v9z" /> },
  sistema: { nome: "Sistema", situacao: "Conexão", icone: <path d="M1.500 9.500h3l2-5.500 4 10 2-4.500h4" /> },
  configuracoes: { nome: "Configurações", situacao: "Este navegador", icone: <><path d="M2 5h8M14 5h2M2 13h2M8 13h8" /><circle cx="12" cy="5" r="2" /><circle cx="6" cy="13" r="2" /></> },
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
    </nav>
  );
}

const PERMISSOES: Record<string, string> = { "operator.read": "ler conversas", "operator.write": "enviar mensagens" };

export function Detalhe({ modulo, cortana, aoFechar }: { modulo: NomeModulo; cortana: Cortana; aoFechar: () => void }) {
  const [confirmar, setConfirmar] = useState(false);
  const { conexao } = cortana;
  const m = MODULOS[modulo];
  const conectada = conexao.tipo === "conectada";
  return (
    <section className="detalhe" aria-label={m.nome}>
      <header><h2>{m.nome}</h2><button type="button" className="discreto" onClick={aoFechar}>Fechar</button></header>
      {m.futuro && <p>{m.futuro} Ainda não está conectado.</p>}
      {modulo === "sistema" && (
        <dl>
          <dt>Gateway</dt><dd>{conectada ? `OpenClaw ${conexao.versao}` : "sem conexão"}</dd>
          <dt>Endereço</dt><dd>{GATEWAY}</dd>
          <dt>Conversa</dt><dd>{SESSAO}</dd>
          <dt>Esta tela pode</dt><dd>{conectada ? conexao.permissoes.map((p) => PERMISSOES[p] ?? p).join(" e ") : "nada, sem conexão"}</dd>
        </dl>
      )}
      {modulo === "configuracoes" && (
        <>
          <p>Aprovar comandos e mudar o modelo continua no <a href={CONTROL_UI} target="_blank" rel="noopener noreferrer">Control UI</a>.</p>
          <p>Esquecer este navegador apaga a credencial guardada aqui. A conversa continua no OpenClaw.</p>
          {confirmar
            ? <div className="acoes"><button type="button" className="discreto perigo" onClick={() => { void cortana.esquecer(); aoFechar(); }}>Sim, esquecer</button><button type="button" className="discreto" onClick={() => setConfirmar(false)}>Cancelar</button></div>
            : <button type="button" className="discreto" onClick={() => setConfirmar(true)}>Esquecer este navegador</button>}
        </>
      )}
    </section>
  );
}

// Uma mensagem da conversa e o que dá para fazer com ela.

import { memo } from "react";
import { semMarcas, type Mensagem as Dados, type Pendente } from "../motor/conversa";
import { NomeDoAnexo } from "./Anexo";
import { CartaoCompromisso } from "./CartaoCompromisso";
import { Copiar, Gesto } from "./Gesto";
import { Texto } from "./Texto";

const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const inteira = (ms: number) => new Date(ms).toLocaleString("pt-BR", { dateStyle: "full", timeStyle: "short" });

type Props = {
  m: Dados;
  /** Continua a anterior: o nome e a hora já estão nela. */
  junta: boolean;
  aoOuvir?: (id: string) => void;
  aoCorrigir?: (texto: string) => void;
  aoPerguntar?: (pergunta: string) => void;
};

/** `memo`: enquanto uma resposta chega, as outras mensagens não são montadas de novo. */
export const Mensagem = memo(function Mensagem({ m, junta, aoOuvir, aoCorrigir, aoPerguntar }: Props) {
  if (m.de === "voce") {
    return (
      <article className="mensagem voce" aria-label={`Você, às ${hora(m.hora)}`} title={inteira(m.hora)}>
        {m.anexo && <NomeDoAnexo nome={m.anexo.nome} />}
        <Texto>{m.texto}</Texto>
        {aoCorrigir && <Gesto nome="Corrigir e mandar de novo" aoTocar={() => aoCorrigir(m.texto)}><path d="M3 15l.8-3.400L12 3.400a1.500 1.500 0 0 1 2.100 0l.5.5a1.500 1.500 0 0 1 0 2.100L6.400 14.200zM10.500 5l2.500 2.500" /></Gesto>}
      </article>
    );
  }
  const dela = m.de === "cortana" && !m.compromisso;
  return (
    <article className={`mensagem ${m.de}${junta ? " junta" : ""}`}>
      {!junta && (
        <header>
          {m.de === "cortana" ? "Cortana" : "Aviso"}<time title={inteira(m.hora)}>{hora(m.hora)}</time>
          {m.direto && <span className="direto">Direto dos seus dados</span>}
          {dela && <span className="gestos">
            <Copiar texto={semMarcas(m.texto)} />
            {aoOuvir && <Gesto nome="Ouvir" aoTocar={() => aoOuvir(m.id)}><path d="M3 7v4h2.500L9 14V4L5.500 7zM11.500 6.500a3.500 3.500 0 0 1 0 5M13.500 4.500a6.300 6.300 0 0 1 0 9" /></Gesto>}
          </span>}
        </header>
      )}
      {m.compromisso ? <CartaoCompromisso compromisso={m.compromisso} /> : <Texto>{m.texto}</Texto>}
      {aoPerguntar && m.direto && <button type="button" className="discreto" onClick={() => aoPerguntar(m.direto!)}>Perguntar à Cortana</button>}
    </article>
  );
});

/** Uma mensagem que ainda não chegou ao motor. `nota`: o que falta para ela ir. */
export function ACaminho({ p, nota, aoTentar, aoEditar, aoDescartar }: { p: Pendente; nota: string; aoTentar: () => void; aoEditar: () => void; aoDescartar: () => void }) {
  return (
    <article className="mensagem voce" aria-label="Você, a caminho">
      {p.extras?.anexo && <NomeDoAnexo nome={p.extras.anexo.nome} />}
      <Texto>{p.texto}</Texto>
      {(p.erro || nota) && (
        <div className={p.erro ? "alerta" : "nota"} role={p.erro ? "alert" : "status"}>
          {p.erro ?? nota}
          <div className="acoes">
            {p.erro && <button type="button" className="discreto" onClick={aoTentar}>Tentar de novo</button>}
            <button type="button" className="discreto" onClick={aoEditar}>Editar</button>
            <button type="button" className="discreto" onClick={aoDescartar}>Descartar</button>
          </div>
        </div>
      )}
    </article>
  );
}

import { abreAGoogleAgenda, type Compromisso } from "../motor/conversa";

const emLista = (linhas: string[]) => <ul>{linhas.map((x, i) => <li key={i}>{x}</li>)}</ul>;

/** Mostra o compromisso preparado. Nada existe na agenda até o usuário salvar lá. */
export function CartaoCompromisso({ compromisso: c }: { compromisso: Compromisso }) {
  return (
    <section className="compromisso" aria-label={`Compromisso para salvar: ${c.titulo}`}>
      <h2>{c.titulo}</h2>
      <p>{c.quando}</p>
      {c.local && <p>Local: {c.local}</p>}
      {c.conflitos.length > 0 && <div className="alerta">Já existe nesse período:{emLista(c.conflitos)}</div>}
      {!!c.livres?.length && <div className="fraco">Também está na agenda, marcado como livre:{emLista(c.livres)}</div>}
      {c.conferido ? !c.conflitos.length && <p className="fraco">Nenhum conflito na agenda.</p>
        : <p className="alerta">Conflitos não conferidos: {c.motivo}.</p>}
      {abreAGoogleAgenda(c.link) && <a className="discreto aprovar" href={c.link} target="_blank" rel="noopener noreferrer">Abrir na Google Agenda</a>}
      <small>Ainda não foi criado. Confira os dados e clique em Salvar na página do Google.</small>
    </section>
  );
}

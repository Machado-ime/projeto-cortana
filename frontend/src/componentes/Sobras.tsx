// O que ficou sem fazer, no painel Tarefas: um clique marca como feito, leva para o outro dia ou
// larga. De manhã é o que sobrou do último plano; à noite, é assim que o dia se fecha.

import { useState } from "react";
import { maiuscula, nomeDoDia, type Sobra } from "../motor/tarefas";
import type { Fazer } from "../usarDia";
import { Marcar } from "./CamposDaTarefa";

export function Sobras({ itens, para, hoje, desligado, fazer }: { itens: Sobra[]; para: string; hoje: string; desligado: boolean; fazer: Fazer }) {
  const [levando, setLevando] = useState(false);
  if (!itens.length) return null;
  const destino = nomeDoDia(para, hoje), parado = desligado || levando, deHoje = itens.some((s) => s.dia === hoje);
  const agir = (s: Sobra, acao: "feito" | "levar" | "tirar") => s.tarefa
    ? fazer("tarefa", { numero: s.tarefa.numero, ...{ feito: { acao: "concluir" }, levar: { acao: "editar", prazo: para }, tirar: { acao: "editar", prazo: null } }[acao] })
    : fazer("roteiro", { dia: s.dia, id: s.id, acao, para });
  const levarTudo = async () => {
    setLevando(true);
    for (const s of itens) if (!await agir(s, "levar")) break; // o motivo aparece, e os outros continuam aqui
    setLevando(false);
  };
  return (
    <section className="sobras" aria-label="O que ficou sem fazer">
      <header>
        <p><b>{deHoje ? "Fechar o dia" : `Ficou de ${nomeDoDia(itens[0].dia, hoje)}`}</b>{deHoje ? "O que não deu tempo de fazer." : "Ainda vale fazer?"}</p>
        {itens.length > 1 && <button type="button" className="discreto aprovar" disabled={parado} onClick={() => void levarTudo()}>{levando ? "Levando" : `Levar tudo para ${destino}`}</button>}
      </header>
      <ul>
        {itens.map((s) => (
          <li key={s.id}>
            <Marcar feito={false} nome={s.titulo} desligado={parado} aoMudar={() => void agir(s, "feito")} />
            <span>{s.titulo}{deHoje && s.dia < hoje && <small>de {nomeDoDia(s.dia, hoje)}</small>}{!!s.bloco?.vezes && s.bloco.vezes > 1 && <small className="alerta">adiado {s.bloco.vezes} vezes</small>}</span>
            <button type="button" className="discreto" disabled={parado} onClick={() => void agir(s, "levar")}>{maiuscula(destino)}</button>
            <button type="button" className="discreto" disabled={parado} title={s.tarefa ? "Continua na lista, sem prazo" : s.bloco!.tarefa ? "Sai do plano e continua na lista" : "Sai do plano"} onClick={() => void agir(s, "tirar")}>{s.tarefa ? "Sem data" : "Largar"}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

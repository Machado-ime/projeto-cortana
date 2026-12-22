// Mostra o texto do agente com formatação simples: títulos, listas, negrito,
// código e links. Nunca interpreta HTML, então uma resposta não consegue
// injetar nada na página.

import { Fragment, type ReactNode } from "react";

const TRECHO = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"')\]]+)/g;

function linha(texto: string): ReactNode[] {
  return texto.split(TRECHO).map((p, i) => {
    if (i % 2 === 0) return p;
    if (p.startsWith("`")) return <code key={i}>{p.slice(1, -1)}</code>;
    if (p.startsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>;
    const [, nome, endereco] = /^\[(.+)\]\((.+)\)$/.exec(p) ?? [, p, p];
    return <a key={i} href={endereco} target="_blank" rel="noopener noreferrer">{nome}</a>;
  });
}

const ITEM = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/;

export function Texto({ children }: { children: string }) {
  const blocos: ReactNode[] = [];
  const linhas = children.replace(/\r/g, "").split("\n");
  for (let i = 0; i < linhas.length; ) {
    const atual = linhas[i];
    if (/^\s*```/.test(atual)) {
      const codigo: string[] = [];
      for (i++; i < linhas.length && !/^\s*```/.test(linhas[i]); i++) codigo.push(linhas[i]);
      i++;
      blocos.push(<pre key={i}><code>{codigo.join("\n")}</code></pre>);
    } else if (ITEM.test(atual)) {
      const inicio = ITEM.exec(atual)![1];
      const itens: ReactNode[] = [];
      for (; i < linhas.length && ITEM.test(linhas[i]); i++) itens.push(<li key={i}>{linha(ITEM.exec(linhas[i])![2])}</li>);
      blocos.push(inicio ? <ol key={i} start={Number(inicio)}>{itens}</ol> : <ul key={i}>{itens}</ul>);
    } else if (/^#{1,6}\s/.test(atual)) {
      blocos.push(<p key={++i} className="titulo">{linha(atual.replace(/^#+\s+/, ""))}</p>);
    } else if (!atual.trim()) {
      i++;
    } else {
      const juntas: string[] = [];
      for (; i < linhas.length && linhas[i].trim() && !ITEM.test(linhas[i]) && !/^\s*```|^#{1,6}\s/.test(linhas[i]); i++) juntas.push(linhas[i]);
      blocos.push(<p key={i}>{juntas.map((l, k) => <Fragment key={k}>{k > 0 && <br />}{linha(l)}</Fragment>)}</p>);
    }
  }
  return <>{blocos}</>;
}

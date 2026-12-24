// Mostra o texto do agente com formatação simples: títulos, listas, tabelas,
// negrito, itálico, código e links. Nunca interpreta HTML, então uma resposta
// não consegue injetar nada na página.

import { Fragment, memo, type ReactNode } from "react";
import { Copiar } from "./Gesto";

const TRECHO = /(`[^`\n]+`|\*\*(?=\S)[^\n]+?\*\*|(?<![\w*])\*(?=[^\s*])[^*\n]*[^\s*]\*(?![\w*])|(?<![\w_])_(?=[^\s_])[^_\n]*[^\s_]_(?![\w_])|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"')\]]+)/g;

function linha(texto: string): ReactNode[] {
  return texto.split(TRECHO).map((p, i) => {
    if (i % 2 === 0) return p;
    if (p.startsWith("`")) return <code key={i}>{p.slice(1, -1)}</code>;
    if (p.startsWith("**")) return <strong key={i}>{linha(p.slice(2, -2))}</strong>;
    if (/^[*_]/.test(p)) return <em key={i}>{linha(p.slice(1, -1))}</em>;
    const [, nome, endereco] = /^\[(.+)\]\((.+)\)$/.exec(p) ?? [, p, p];
    return <a key={i} href={endereco} target="_blank" rel="noopener noreferrer">{nome}</a>;
  });
}

const ITEM = /^(\s*)(?:[-*•]|(\d+)[.)])\s+(.*)$/;
const CODIGO = /^\s*```/, TITULO = /^#{1,6}\s/, RISCO = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const FILEIRA = /^\s*\|.*\|\s*$/, DIVISA = /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/;
const celulas = (l: string) => l.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|"));

/** Uma lista e as que estão dentro dela, pelo recuo. Devolve também a linha onde ela acaba. */
function lista(linhas: string[], i: number): [ReactNode, number] {
  const [, recuo, numero] = ITEM.exec(linhas[i])!;
  const comeco = i;
  const itens: ReactNode[] = [];
  while (i < linhas.length) {
    const item = ITEM.exec(linhas[i]);
    if (!item || RISCO.test(linhas[i]) || item[1].length < recuo.length || (item[1].length < recuo.length + 2 && !item[2] !== !numero)) break;
    const chave = i++;
    let dentro: ReactNode;
    const proximo = linhas[i] && ITEM.exec(linhas[i]);
    if (proximo && proximo[1].length >= item[1].length + 2) [dentro, i] = lista(linhas, i);
    itens.push(<li key={chave}>{linha(item[3])}{dentro}</li>);
  }
  return [numero ? <ol key={comeco} start={Number(numero)}>{itens}</ol> : <ul key={comeco}>{itens}</ul>, i];
}

/** `memo`: enquanto uma resposta chega, as outras mensagens não são montadas de novo. */
export const Texto = memo(function Texto({ children }: { children: string }) {
  const blocos: ReactNode[] = [];
  const linhas = children.replace(/\r/g, "").split("\n");
  const tabela = (i: number) => FILEIRA.test(linhas[i]) && DIVISA.test(linhas[i + 1] ?? "");
  const especial = (i: number) => [ITEM, CODIGO, TITULO, RISCO].some((r) => r.test(linhas[i])) || tabela(i);
  for (let i = 0; i < linhas.length; ) {
    const atual = linhas[i];
    if (CODIGO.test(atual)) {
      const codigo: string[] = [];
      for (i++; i < linhas.length && !CODIGO.test(linhas[i]); i++) codigo.push(linhas[i]);
      i++;
      blocos.push(<div key={i} className="codigo"><pre><code>{codigo.join("\n")}</code></pre><Copiar texto={codigo.join("\n")} /></div>);
    } else if (RISCO.test(atual)) {
      blocos.push(<hr key={++i} />);
    } else if (tabela(i)) {
      const topo = celulas(atual), chave = i;
      const fileiras: string[][] = [];
      for (i += 2; i < linhas.length && FILEIRA.test(linhas[i]); i++) fileiras.push(celulas(linhas[i]));
      blocos.push(
        <div key={chave} className="tabela" tabIndex={0}><table>
          <thead><tr>{topo.map((c, k) => <th key={k}>{linha(c)}</th>)}</tr></thead>
          <tbody>{fileiras.map((f, n) => <tr key={n}>{topo.map((_, k) => <td key={k}>{linha(f[k] ?? "")}</td>)}</tr>)}</tbody>
        </table></div>);
    } else if (ITEM.test(atual)) {
      const [bloco, fim] = lista(linhas, i);
      blocos.push(bloco);
      i = fim;
    } else if (TITULO.test(atual)) {
      blocos.push(<p key={++i} className="titulo">{linha(atual.replace(/^#+\s+/, ""))}</p>);
    } else if (!atual.trim()) {
      i++;
    } else {
      const juntas: string[] = [atual];
      for (i++; i < linhas.length && linhas[i].trim() && !especial(i); i++) juntas.push(linhas[i]);
      blocos.push(<p key={i}>{juntas.map((l, k) => <Fragment key={k}>{k > 0 && <br />}{linha(l)}</Fragment>)}</p>);
    }
  }
  return <>{blocos}</>;
});

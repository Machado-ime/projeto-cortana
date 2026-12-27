import { useCallback, useEffect, useMemo, useState } from "react";
import { enderecoComCodigo, gerarQr } from "../qr";
import { pedir } from "../usarCortana";

type Situacao = { endereco: string | null; codigo: { codigo: string; expira: number } | null; aparelhos: { id: string; nome: string; criado: number; visto: number }[] };
const dia = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

// O código nasce embaixo das conversas guardadas, fora do que se vê no painel.
const mostrar = (bloco: HTMLElement | null) => bloco?.scrollIntoView({ block: "nearest" });

/** Em fundo branco e com margem: sem os dois, a câmera não lê. */
export function Qr({ texto, rotulo }: { texto: string; rotulo: string }) {
  const grade = useMemo(() => { try { return gerarQr(texto); } catch { return undefined; } }, [texto]);
  if (!grade) return null; // endereço longo demais: sobra digitar
  const lado = grade.length + 8;
  const quadrados = grade.flatMap((linha, l) => linha.flatMap((escuro, c) => (escuro ? [`M${c + 4} ${l + 4}h1v1h-1z`] : []))).join("");
  return (
    <svg className="qr" viewBox={`0 0 ${lado} ${lado}`} role="img" aria-label={rotulo} shapeRendering="crispEdges">
      <rect width={lado} height={lado} fill="#fff" /><path d={quadrados} fill="#000" />
    </svg>
  );
}

/** Só aparece na tela deste computador: autorizar e remover quem usa a Cortana de fora. */
export function Aparelhos() {
  const [situacao, setSituacao] = useState<Situacao>();
  const [falha, setFalha] = useState<string>();
  const [removendo, setRemovendo] = useState<string>();

  const ler = useCallback(() => fetch("/motor/aparelhos").then(async (r) => { if (!r.ok) throw new Error(); setSituacao(await r.json()); })
    .catch(() => setFalha("Não consegui ler a lista de aparelhos.")), []);
  // Enquanto o painel está aberto, para mostrar o telefone assim que ele entra.
  useEffect(() => { void ler(); const t = setInterval(() => void ler(), 3_000); return () => clearInterval(t); }, [ler]);

  const fazer = (caminho: string, dados?: object) => { setFalha(undefined); void pedir(caminho, dados).catch((e: Error) => setFalha(e.message)).finally(() => void ler()); };
  if (!situacao) return falha ? <p role="alert">{falha}</p> : null;
  const { endereco, codigo, aparelhos } = situacao;
  return (
    <div className="guardados">
      <h3>Aparelhos</h3>
      {!endereco && <p>O acesso pelo celular ainda não foi ligado.</p>}
      {codigo && (
        <div ref={mostrar}>
          <p>No telefone, com o Tailscale ligado, aponte a câmera e toque em Entrar:</p>
          <Qr texto={enderecoComCodigo(endereco!, codigo.codigo)} rotulo="QR code para autorizar o telefone" />
          <p>Ou abra <strong>https://{endereco}</strong> e digite:</p>
          <p className="codigo">{codigo.codigo.slice(0, 4)} {codigo.codigo.slice(4)}</p>
          <p>Vale uma vez, até {new Date(codigo.expira).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. Quem entrar poderá ler a conversa e aprovar mudanças.</p>
          <button type="button" className="discreto" onClick={() => fazer("aparelhos/codigo", { cancelar: true })}>Cancelar código</button>
        </div>
      )}
      {endereco && !codigo && <button type="button" className="discreto" onClick={() => fazer("aparelhos/codigo")}>Autorizar aparelho</button>}
      {aparelhos.length > 0 && (
        <ul>{aparelhos.map((a) => (
          <li key={a.id}>
            <span>{a.nome}<small>Entrou em {dia(a.criado)}. Último uso em {dia(a.visto)}.</small></span>
            {removendo === a.id
              ? <button type="button" className="discreto" onClick={() => { setRemovendo(undefined); fazer("aparelhos/remover", { id: a.id }); }}>Sim, remover</button>
              : <button type="button" className="discreto" onClick={() => setRemovendo(a.id)}>Remover</button>}
          </li>
        ))}</ul>
      )}
      {falha && <p role="alert">{falha}</p>}
    </div>
  );
}

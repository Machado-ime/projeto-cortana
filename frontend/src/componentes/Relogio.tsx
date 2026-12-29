import { useCallback, useEffect, useState } from "react";
import { diaEHora } from "../motor/tarefas";
import { pedir } from "../usarCortana";
import { Qr } from "./Aparelhos";

type Situacao = { endereco: string | null; ligado: number | null; pausado: boolean; recebido: number | null; codigo: { link: string; endereco: string; segredo: string; expira: number } | null };

// O botão que abre fica no rodapé, e isto, no alto.
const mostrar = (bloco: HTMLElement | null) => bloco?.scrollIntoView({ block: "nearest" });

/** Só aparece na tela deste computador: ligar e desligar o telefone que manda as medidas do relógio. */
export function Relogio({ aoMudar }: { aoMudar: () => void }) {
  const [situacao, setSituacao] = useState<Situacao>();
  const [falha, setFalha] = useState<string>();
  const [certeza, setCerteza] = useState<"desligar" | "apagar">();

  const ler = useCallback(() => fetch("/motor/aparelhos/relogio").then(async (r) => { if (!r.ok) throw new Error(); setSituacao(await r.json()); })
    .catch(() => setFalha("Não consegui ler a ligação com o telefone.")), []);
  // Enquanto está aberto, para mostrar assim que o telefone responde.
  useEffect(() => { void ler(); const t = setInterval(() => void ler(), 3_000); return () => clearInterval(t); }, [ler]);
  const recebido = situacao?.recebido;
  useEffect(() => { if (recebido !== undefined) aoMudar(); }, [recebido, aoMudar]);

  const fazer = (acao: string) => { setFalha(undefined); setCerteza(undefined); void pedir("aparelhos/relogio", { acao }).catch((e: Error) => setFalha(e.message)).finally(() => { void ler(); aoMudar(); }); };
  const botao = (acao: "desligar" | "apagar", nome: string) => (
    <button type="button" className="discreto" onClick={() => (certeza === acao ? fazer(acao) : setCerteza(acao))}>{certeza === acao ? `Sim, ${nome.toLowerCase()}` : nome}</button>
  );
  if (!situacao) return falha ? <p role="alert">{falha}</p> : null;
  const { endereco, ligado, pausado, codigo } = situacao;
  return (
    <section ref={mostrar} className="guardados relogio" aria-label="Ligar o relógio">
      <h3>Relógio</h3>
      {!endereco && <p>O acesso pelo celular ainda não foi ligado, e é por ele que as medidas chegam.</p>}
      {codigo && (
        <>
          <p>No telefone, com o Tailscale ligado, abra o <strong>Life Dashboard</strong>, toque em <strong>Scan a pairing code</strong>, aponte para o código e toque em <strong>Pair</strong>:</p>
          <Qr texto={codigo.link} rotulo="QR code para ligar o telefone que manda as medidas" />
          <p>Vale até {new Date(codigo.expira).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. Quem ler este código pode mandar medidas, mas não consegue ver nada.</p>
          <details><summary>A câmera não leu?</summary><p>No app, em Health, ponha este endereço e esta chave (HMAC secret):</p><p><code>{codigo.endereco}</code></p><p><code>{codigo.segredo}</code></p></details>
          <button type="button" className="discreto" onClick={() => fazer("cancelar")}>Cancelar código</button>
        </>
      )}
      {!codigo && <p>{!ligado ? "Nenhum telefone ligado." : `Telefone ligado ${diaEHora(ligado)}. ${pausado ? "O recebimento está desligado. O telefone guarda o que mandaria e entrega quando você ligar de novo." : recebido ? `Última chegada ${diaEHora(recebido)}.` : "Ainda não chegou nenhuma medida: no app, toque em Sync Now."}`}</p>}
      {!codigo && (
        <p className="botoes">
          {endereco && <button type="button" className="discreto" onClick={() => fazer("ligar")}>{ligado ? "Trocar de telefone" : "Mostrar o QR code"}</button>}
          {ligado && <button type="button" className="discreto" onClick={() => fazer(pausado ? "voltar" : "pausar")}>{pausado ? "Ligar de novo" : "Parar de receber"}</button>}
          {ligado && botao("desligar", "Desligar o telefone")}
          {recebido && botao("apagar", "Apagar as medidas")}
        </p>
      )}
      {certeza === "apagar" && <p>Apaga deste computador tudo o que o relógio mandou. No telefone, nada muda.</p>}
      {falha && <p role="alert">{falha}</p>}
    </section>
  );
}

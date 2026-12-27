import { useEffect, useState, type FormEvent } from "react";
import { codigoDoEndereco } from "../qr";

// O QR code abre a página com o código no endereço. Ele é tirado de lá na hora,
// para não ficar no histórico, mesmo se este aparelho já estiver autorizado.
let daCamera = "";
function colher(): void {
  if (!location.hash.startsWith("#codigo")) return;
  daCamera = codigoDoEndereco(location.hash) ?? "";
  history.replaceState(history.state, "", location.pathname + location.search);
  setTimeout((lido) => { if (daCamera === lido) daCamera = ""; }, 60_000, daCamera); // neste aparelho, que já entrou, ninguém vai usar
}
colher();
addEventListener("hashchange", colher); // a câmera pode reaproveitar uma aba já aberta

/** O nome aparece na lista de aparelhos do computador. */
const nomeDaqui = () => /iPhone|iPad/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Telefone Android" : "Outro computador";

/** A primeira tela em um aparelho que ainda não foi autorizado. */
export function Entrada({ aoEntrar }: { aoEntrar: (codigo: string, nome: string) => Promise<void> }) {
  const [codigo, setCodigo] = useState(daCamera);
  const [lido, setLido] = useState(daCamera !== "");
  const [nome, setNome] = useState(nomeDaqui);
  const [erro, setErro] = useState<string>();
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    const chegou = () => { if (daCamera) { setCodigo(daCamera); setLido(true); setErro(undefined); } daCamera = ""; };
    chegou();
    addEventListener("hashchange", chegou);
    return () => removeEventListener("hashchange", chegou);
  }, []);
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    setErro(undefined);
    aoEntrar(codigo, nome).catch((f: Error) => { setErro(f.message); setCodigo(""); setLido(false); }).finally(() => setEnviando(false));
  };
  return (
    <main className="entrada">
      <h1>CORTANA</h1>
      <form onSubmit={enviar}>
        <p>{lido ? "Li o código pela câmera. Se for o mesmo que aparece no computador, toque em Entrar." : "No computador, abra a Cortana em Configurações e escolha \"Autorizar aparelho\". Aponte a câmera para o QR code ou digite aqui o código."}</p>
        <label>Código<input value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" required minLength={8} autoFocus={!lido} /></label>
        <label>Nome deste aparelho<input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={40} required /></label>
        {erro && <p className="alerta" role="alert">{erro}</p>}
        <button type="submit" className="discreto aprovar" disabled={enviando || codigo.length !== 8}>{enviando ? "Entrando" : "Entrar"}</button>
      </form>
    </main>
  );
}

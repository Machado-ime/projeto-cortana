import { useState, type FormEvent } from "react";

/** O nome aparece na lista de aparelhos do computador. */
const nomeDaqui = () => /iPhone|iPad/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Telefone Android" : "Outro computador";

/** A primeira tela em um aparelho que ainda não foi autorizado. */
export function Entrada({ aoEntrar }: { aoEntrar: (codigo: string, nome: string) => Promise<void> }) {
  const [codigo, setCodigo] = useState("");
  const [nome, setNome] = useState(nomeDaqui);
  const [erro, setErro] = useState<string>();
  const [enviando, setEnviando] = useState(false);
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    setErro(undefined);
    aoEntrar(codigo, nome).catch((f: Error) => { setErro(f.message); setCodigo(""); }).finally(() => setEnviando(false));
  };
  return (
    <main className="entrada">
      <h1>CORTANA</h1>
      <form onSubmit={enviar}>
        <p>No computador, abra a Cortana em Configurações e escolha "Autorizar aparelho". Digite aqui o código que aparecer.</p>
        <label>Código<input value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" autoComplete="one-time-code" required minLength={8} autoFocus /></label>
        <label>Nome deste aparelho<input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={40} required /></label>
        {erro && <p className="alerta" role="alert">{erro}</p>}
        <button type="submit" className="discreto aprovar" disabled={enviando || codigo.length !== 8}>{enviando ? "Entrando" : "Entrar"}</button>
      </form>
    </main>
  );
}

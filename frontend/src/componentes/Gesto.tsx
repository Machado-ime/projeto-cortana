// Os botões pequenos de uma mensagem.

import { useEffect, useState, type ReactNode } from "react";

export function Gesto({ nome, aoTocar, children }: { nome: string; aoTocar: () => void; children: ReactNode }) {
  return <button type="button" className="gesto" aria-label={nome} title={nome} onClick={aoTocar}><svg viewBox="0 0 18 18" aria-hidden="true">{children}</svg></button>;
}

export function Copiar({ texto }: { texto: string }) {
  const [resultado, setResultado] = useState<"Copiado" | "Não consegui copiar">();
  useEffect(() => { const t = setTimeout(() => setResultado(undefined), 2_000); return () => clearTimeout(t); }, [resultado]);
  return (
    <>
      <span role="status">{resultado}</span>
      <Gesto nome="Copiar" aoTocar={() => void navigator.clipboard.writeText(texto).then(() => setResultado("Copiado"), () => setResultado("Não consegui copiar"))}>
        <rect x="6" y="6" width="9" height="9.500" rx="1" /><path d="M12 6V3.500a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1V11a1 1 0 0 0 1 1h2" />
      </Gesto>
    </>
  );
}

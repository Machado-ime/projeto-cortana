import { useRef } from "react";

const Icone = () => <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M14.500 8.500l-5.700 5.700a3.500 3.500 0 0 1-5-5l6-6a2.300 2.300 0 0 1 3.300 3.300l-6 6a1.200 1.200 0 0 1-1.700-1.700l5.300-5.300" /></svg>;

export function Clipe({ desligado, aoEscolher }: { desligado: boolean; aoEscolher: (arquivo: File) => void }) {
  const entrada = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={entrada} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.txt,.md"
        onChange={(e) => { const [a] = e.target.files ?? []; if (a) aoEscolher(a); e.target.value = ""; }} />
      <button type="button" className="clipe" aria-label="Anexar arquivo" title="Anexar arquivo (PDF, imagem ou texto, até 10 MB)" disabled={desligado} onClick={() => entrada.current?.click()}><Icone /></button>
    </>
  );
}

export const NomeDoAnexo = ({ nome }: { nome: string }) => <p className="anexo"><Icone />{nome}</p>;

/** A faixa acima do campo: o que vai junto, para onde vai e como desistir. */
export function PainelAnexo({ nome, aoTirar }: { nome: string; aoTirar: () => void }) {
  return (
    <div className="voz anexar">
      <div><NomeDoAnexo nome={nome} /><small>Vai para a Anthropic com a sua mensagem. Arquivo longo gasta mais do plano.</small></div>
      <button type="button" className="discreto" onClick={aoTirar}>Tirar</button>
    </div>
  );
}

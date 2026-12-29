/** A alça entre a esfera e a conversa: recolhe e reabre. É sempre o mesmo botão, para o foco do teclado não se perder. */
export function Recolher({ recolhida, sinal, aoMudar }: { recolhida: boolean; sinal?: string; aoMudar: (recolher: boolean) => void }) {
  const nome = recolhida ? "Abrir a conversa" : "Recolher a conversa";
  return (
    <button type="button" className={sinal ? "alca com-sinal" : "alca"} aria-expanded={!recolhida} aria-controls="conversa"
      aria-label={sinal ? `${nome}. ${sinal}` : nome} title={sinal ? `${nome} (${sinal.toLowerCase()})` : nome} onClick={() => aoMudar(!recolhida)}>
      <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M6.500 3.500L12 9l-5.500 5.500" /></svg>
      <span aria-hidden="true">Conversa</span>
    </button>
  );
}

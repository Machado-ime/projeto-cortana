import { useEffect, useState } from "react";
import type { Voz } from "../voz/usarVoz";

/** Um clique grava, o segundo encerra e transcreve. */
export function Microfone({ voz, podeIniciar }: { voz: Voz; podeIniciar: boolean }) {
  const { tipo } = voz.estado;
  const gravando = tipo === "gravando";
  const nome = gravando ? "Encerrar a gravação e enviar" : "Falar com a Cortana";
  return (
    <button type="button" className={gravando ? "microfone gravando" : "microfone"} aria-label={nome} title={nome} aria-pressed={gravando}
      disabled={!gravando && (!podeIniciar || tipo === "permissao" || tipo === "transcrevendo")}
      onClick={() => void (gravando ? voz.terminar() : voz.iniciar())}>
      <svg viewBox="0 0 18 18" aria-hidden="true">
        {gravando ? <rect x="5" y="5" width="8" height="8" rx="1" fill="currentColor" />
          : <><rect x="6.500" y="1.500" width="5" height="9" rx="2.500" /><path d="M3.500 8.500a5.500 5.500 0 0 0 11 0M9 14v2.500M6.500 16.500h5" /></>}
      </svg>
    </button>
  );
}

function Relogio({ inicio }: { inicio: number }) {
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 500); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((agora - inicio) / 1000));
  return <span aria-hidden="true">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>;
}

/** A faixa acima do campo: o que o microfone está fazendo e como desistir. */
export function PainelVoz({ voz }: { voz: Voz }) {
  const { estado } = voz;
  if (estado.tipo === "inativo") return null;
  if (estado.tipo === "erro") {
    return <div className="voz alerta" role="alert"><p>{estado.motivo}</p><button type="button" className="discreto" onClick={voz.cancelar}>Fechar</button></div>;
  }
  return (
    <div className="voz">
      {estado.tipo === "gravando"
        ? <p><span className="ponto" />Microfone ligado <Relogio inicio={estado.inicio} /></p>
        : <p>{estado.tipo === "permissao" ? "Permita o microfone no aviso do navegador" : "Transcrevendo neste computador"}</p>}
      {estado.tipo === "gravando" && <button type="button" className="discreto" onClick={voz.refazer}>Refazer</button>}
      <button type="button" className="discreto" onClick={voz.cancelar}>{estado.tipo === "gravando" ? "Descartar" : "Cancelar"}</button>
    </div>
  );
}

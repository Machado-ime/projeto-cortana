import { useEffect, useState } from "react";
import { DE_FORA } from "../configuracao";
import type { Escuta } from "../voz/usarEscuta";
import type { Fala } from "../voz/usarFala";
import type { Voz } from "../voz/usarVoz";

/** Um clique grava, o segundo encerra e transcreve. */
export function Microfone({ voz, podeIniciar, aoIniciar }: { voz: Voz; podeIniciar: boolean; aoIniciar: () => void }) {
  const { tipo } = voz.estado;
  const gravando = tipo === "gravando";
  const nome = gravando ? "Encerrar a gravação e enviar" : "Falar com a Cortana";
  return (
    <button type="button" className={gravando ? "microfone gravando" : "microfone"} aria-label={nome} title={nome} aria-pressed={gravando}
      disabled={!gravando && (!podeIniciar || tipo === "permissao" || tipo === "transcrevendo")}
      onClick={() => { if (gravando) void voz.terminar(); else { aoIniciar(); void voz.iniciar(); } }}>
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
  if (estado.tipo === "duvida") {
    return (
      <div className="voz">
        <p>Ouvi “{estado.texto}”, sem o meu nome. Era comigo?</p>
        <button type="button" className="discreto" onClick={voz.confirmar}>Enviar</button>
        <button type="button" className="discreto" onClick={voz.cancelar}>Não era</button>
      </div>
    );
  }
  return (
    <div className="voz">
      {estado.tipo === "gravando"
        ? <p><span className="ponto" />Microfone ligado <Relogio inicio={estado.inicio} /></p>
        : <p>{estado.tipo === "permissao" ? "Permita o microfone no aviso do navegador" : "Transcrevendo no seu computador"}</p>}
      {estado.tipo === "gravando" && <button type="button" className="discreto" onClick={voz.refazer}>Refazer</button>}
      <button type="button" className="discreto" onClick={voz.cancelar}>{estado.tipo === "gravando" ? "Descartar" : "Cancelar"}</button>
    </div>
  );
}

/** A faixa da escuta: visível sempre que o microfone estiver aberto. */
export function PainelEscuta({ escuta }: { escuta: Escuta }) {
  const { estado, sinal } = escuta;
  if (estado.tipo === "desligada") {
    if (!escuta.convidar || DE_FORA) return null; // no telefone, ocuparia a conversa e gastaria a bateria
    return (
      <div className="voz convite">
        <p>Quer me chamar dizendo “Cortana”? O microfone fica ligado, e o som só é examinado neste aparelho até você dizer meu nome.</p>
        <button type="button" className="discreto aprovar" onClick={escuta.alternar}>Ligar a escuta</button>
        <button type="button" className="discreto" onClick={escuta.dispensar}>Agora não</button>
      </div>
    );
  }
  if (estado.tipo === "erro") {
    return <div className="voz alerta" role="alert"><p>{estado.motivo}</p><button type="button" className="discreto" onClick={escuta.ligar}>Ligar de novo</button><button type="button" className="discreto" onClick={escuta.desligar}>Fechar</button></div>;
  }
  if (estado.tipo === "captando") {
    return (
      <div className="voz">
        <p><span className="ponto" />{estado.continua ? "Pode continuar" : "Pode falar"} <Relogio inicio={estado.inicio} /></p>
        <button type="button" className="discreto" onClick={escuta.encerrar}>Enviar já</button>
        <button type="button" className="discreto" onClick={escuta.cancelar}>{estado.continua ? "Encerrar" : "Descartar"}</button>
      </div>
    );
  }
  const ouvindo = estado.tipo === "esperando";
  if (ouvindo && sinal.mudo) {
    return (
      <div className="voz alerta" role="alert">
        <p>O microfone{sinal.microfone && ` “${sinal.microfone}”`} está ligado, mas não chega nenhum som. Veja se ele está no mudo ou escolha outro nas configurações do navegador.</p>
        <button type="button" className="discreto" onClick={escuta.desligar}>Desligar a escuta</button>
      </div>
    );
  }
  const texto = { toque: "Clique em qualquer lugar da página para a escuta começar", permissao: "Permita o microfone no aviso do navegador", carregando: "Preparando a escuta", esperando: sinal.quase ? "Quase ouvi meu nome. Fale de novo, mais perto" : "Microfone ligado, à espera do nome", pausada: estado.tipo === "pausada" && estado.interrompivel ? "Diga “Cortana” para interromper" : "Escuta em pausa" }[estado.tipo];
  return (
    <div className="voz">
      <p title={sinal.microfone || undefined}>{ouvindo && <span className="ponto calmo" />}{texto}</p>
      {ouvindo && <meter className="nivel" aria-label="Som que chega do microfone" min={0} max={1} value={Math.min(1, Math.sqrt(sinal.nivel) * 2.5)} />}
      <button type="button" className="discreto" onClick={escuta.desligar}>Desligar a escuta</button>
    </div>
  );
}

/** A faixa da fala: parar enquanto ela fala, ouvir de novo se foi interrompida. */
export function PainelFala({ fala }: { fala: Fala }) {
  const { estado } = fala;
  if (estado.tipo === "calada") return null;
  if (estado.tipo === "preparando" || estado.tipo === "falando") {
    return <div className="voz"><p>{estado.tipo === "falando" ? "Cortana falando" : "Preparando a fala"}</p><button type="button" className="discreto" onClick={fala.parar}>Parar a fala</button></div>;
  }
  const erro = estado.tipo === "erro";
  return (
    <div className={erro ? "voz alerta" : "voz"} role={erro ? "alert" : undefined}>
      <p>{erro ? estado.motivo : "Fala interrompida"}</p>
      <button type="button" className="discreto" onClick={() => { fala.preparar(); fala.falar(estado.id); }}>{erro ? "Tentar de novo" : "Ouvir de novo"}</button>
      <button type="button" className="discreto" onClick={fala.calar}>Fechar</button>
    </div>
  );
}

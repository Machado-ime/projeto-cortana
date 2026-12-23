// A chamada pelo nome: com a escuta ligada, o microfone fica aberto e o som é
// examinado dentro do navegador. Só depois de "Cortana" ele é gravado e segue
// para a transcrição, que também roda neste computador.

import { useCallback, useEffect, useRef, useState } from "react";
import { Atencao, Turno } from "./chamado";
import { BLOCO, type Nota } from "./detector";
import { abrirMicrofone, montarWav, motivoDaFalha } from "./gravador";

export type EstadoEscuta =
  | { tipo: "desligada" }
  | { tipo: "permissao" }
  | { tipo: "carregando" }
  | { tipo: "esperando" }
  | { tipo: "captando"; inicio: number }
  | { tipo: "pausada" }
  | { tipo: "erro"; motivo: string };

const ANTES = 20; // blocos guardados antes da chamada (1,6 s), para conferir o nome
const ATRASO = 25; // com 2 s de som na fila, o computador não está dando conta

type Aviso = { tipo: "pronto" } | { tipo: "erro"; motivo: string } | ({ tipo: "nota" } & Nota);

/** Uma escuta em andamento, do clique em ligar até desligar. */
function abrir(mudar: (e: EstadoEscuta) => void, entregar: (wav: Blob) => void) {
  const ouvido = new Worker(new URL("./ouvido.worker.ts", import.meta.url), { type: "module" });
  const atencao = new Atencao();
  let turno: Turno | undefined;
  let recentes: Float32Array[] = []; // o que ainda pode virar pergunta; o resto é esquecido
  let resto = new Float32Array(0);
  let naFila = 0, ignorar = 0;
  let pronto = false, pausada = false, fechada = false;
  let soltar: (() => void) | undefined, liberar: (() => void) | undefined;

  const fechar = () => {
    fechada = true;
    ouvido.terminate();
    soltar?.();
    liberar?.();
    recentes = [];
  };
  const falhar = (motivo: string) => { if (!fechada) { fechar(); mudar({ tipo: "erro", motivo }); } };
  const esperar = () => {
    turno = undefined;
    recentes = [];
    atencao.zerar();
    ignorar = naFila; // notas de som anterior a este ponto não valem mais
    ouvido.postMessage("zerar");
    if (pronto) mudar({ tipo: pausada ? "pausada" : "esperando" });
  };
  const encerrar = () => {
    if (!turno) return;
    const wav = montarWav(recentes);
    esperar();
    entregar(wav);
  };

  ouvido.onerror = () => falhar("Não consegui abrir a escuta neste navegador.");
  ouvido.onmessage = ({ data }: MessageEvent<Aviso>) => {
    if (fechada) return;
    if (data.tipo === "erro") return falhar(data.motivo);
    if (data.tipo === "pronto") { pronto = true; return mudar({ tipo: pausada ? "pausada" : "esperando" }); }
    naFila--;
    if (ignorar > 0) return void ignorar--;
    if (pausada) return;
    if (turno) {
      const passo = turno.passo(data.fala);
      if (passo === "fim") encerrar();
      if (passo === "nada") esperar();
    } else if (atencao.chamou(data.palavra)) {
      turno = new Turno();
      mudar({ tipo: "captando", inicio: Date.now() });
    }
  };

  const ouvir = (parte: Float32Array) => {
    if (!pronto || pausada) return; // em pausa, o som é jogado fora
    const junto = new Float32Array(resto.length + parte.length);
    junto.set(resto);
    junto.set(parte, resto.length);
    let i = 0;
    for (; i + BLOCO <= junto.length; i += BLOCO) {
      const bloco = junto.slice(i, i + BLOCO);
      recentes.push(bloco);
      if (!turno && recentes.length > ANTES) recentes.shift();
      if (naFila >= ATRASO && !turno) continue;
      naFila++;
      ouvido.postMessage(bloco);
    }
    resto = junto.slice(i);
  };

  void (async () => {
    // Só uma aba escuta por vez; senão, duas responderiam à mesma chamada.
    const vez = await new Promise<boolean>((ok) => {
      navigator.locks.request("cortana-escuta", { ifAvailable: true }, (trava) => {
        ok(!!trava);
        return trava ? new Promise<void>((solta) => { liberar = solta; if (fechada) solta(); }) : undefined;
      }).catch(() => ok(false));
    });
    if (!vez) return falhar("A escuta já está ligada em outra aba.");
    try {
      const s = await abrirMicrofone(ouvir, () => falhar("O microfone foi desconectado. A escuta foi desligada."));
      if (fechada) return s();
      soltar = s;
      if (!pronto) mudar({ tipo: "carregando" });
    } catch (erro) {
      falhar(motivoDaFalha(erro));
    }
  })();

  return {
    fechar, encerrar,
    cancelar: () => { if (turno) esperar(); },
    pausar(sim: boolean) {
      if (sim === pausada) return;
      pausada = sim;
      resto = new Float32Array(0);
      esperar();
    },
  };
}

export function usarEscuta() {
  const [estado, setEstado] = useState<EstadoEscuta>({ tipo: "desligada" });
  const atual = useRef<ReturnType<typeof abrir>>(undefined);
  const pausada = useRef(true);
  const destino = useRef<(wav: Blob) => void>(() => {});

  const desligar = useCallback(() => {
    atual.current?.fechar();
    atual.current = undefined;
    setEstado({ tipo: "desligada" });
  }, []);

  /** Começa sempre desligada: ligar é uma escolha feita a cada abertura da tela. */
  const alternar = useCallback(() => {
    if (atual.current) return desligar();
    setEstado({ tipo: "permissao" });
    atual.current = abrir((e) => { if (e.tipo === "erro") atual.current = undefined; setEstado(e); }, (wav) => destino.current(wav));
    atual.current.pausar(pausada.current);
  }, [desligar]);

  const pausar = useCallback((sim: boolean) => { pausada.current = sim; atual.current?.pausar(sim); }, []);
  const entregarPara = useCallback((f: (wav: Blob) => void) => { destino.current = f; }, []);
  const encerrar = useCallback(() => atual.current?.encerrar(), []);
  const cancelar = useCallback(() => atual.current?.cancelar(), []);

  useEffect(() => () => { atual.current?.fechar(); }, []);
  return { estado, ligada: !["desligada", "erro"].includes(estado.tipo), alternar, desligar, pausar, entregarPara, encerrar, cancelar };
}

export type Escuta = ReturnType<typeof usarEscuta>;

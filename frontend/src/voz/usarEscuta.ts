// A chamada pelo nome: com a escuta ligada, o microfone fica aberto e o som é
// examinado dentro do navegador. Só depois de "Cortana" ele é gravado e segue
// para a transcrição, que também roda no computador da Cortana.

import { useCallback, useEffect, useRef, useState } from "react";
import { Atencao, Turno } from "./chamado";
import { BLOCO, type Nota } from "./detector";
import { abrirMicrofone, montarWav, motivoDaFalha } from "./gravador";

export type EstadoEscuta =
  | { tipo: "desligada" }
  | { tipo: "permissao" }
  | { tipo: "toque" } // o navegador só libera o som depois de um clique na página
  | { tipo: "carregando" }
  | { tipo: "esperando" }
  | { tipo: "captando"; inicio: number; continua: boolean }
  | { tipo: "pausada"; interrompivel: boolean }
  | { tipo: "erro"; motivo: string };

/** O que a faixa mostra sobre o som que chega. */
export type Sinal = { nivel: number; mudo: boolean; quase: boolean; microfone: string };
/** "nome": enquanto ela fala, só o nome é ouvido, para você poder interromper. */
export type Pausa = false | "nome" | true;
export type Entrega = (wav: Blob, continua: boolean, forte: boolean) => void;

const GAVETA = "cortana-escuta-ligada";
const ANTES = 20; // blocos guardados antes da chamada (1,6 s), para conferir o nome
const ANTES_NA_FALA = 12; // ao interromper, menos: antes do nome vem a voz dela
const ATRASO = 25; // com 2 s de som na fila, o computador não está dando conta
const SEM_SOM = 0.0002; // abaixo disto por 5 s desde que ligou, o microfone não está mandando som
const QUARTO_QUIETO = 375; // depois que já houve som, só 30 s de zero absoluto contam como defeito
const QUASE = 0.15;
const ATENTA = 5 * 60_000; // de quanto em quanto tempo avisa o motor que a escuta segue ligada

type Aviso = { tipo: "pronto" } | { tipo: "erro"; motivo: string } | ({ tipo: "nota" } & Nota);

/** Conta ao registro da Cortana o que a escuta fez: só números, nunca o som nem o texto. */
export function anotar(evento: string, dados: Record<string, string | number | boolean> = {}): void {
  void fetch("/motor/escuta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ evento, ...dados }) }).catch(() => {});
}

/** Uma escuta em andamento, do clique em ligar até desligar. */
function abrir(mudar: (e: EstadoEscuta) => void, entregar: Entrega, sinalizar: (s: Sinal) => void, interromper: () => void) {
  const ouvido = new Worker(new URL("./ouvido.worker.ts", import.meta.url), { type: "module" });
  const atencao = new Atencao();
  let turno: Turno | undefined;
  let forte = true; // o detector teve certeza da chamada
  let continua = false; // a pergunta atual veio sem o nome, na sequência da conversa
  let recentes: Float32Array[] = []; // o que ainda pode virar pergunta; o resto é esquecido
  let resto = new Float32Array(0);
  let naFila = 0, ignorar = 0;
  let pronto = false, pausada: Pausa = false, fechada = false, som = false;
  let adiada: Pausa | undefined; // pausa pedida no meio da sua fala: vale quando ela terminar
  let soltar: (() => void) | undefined, liberar: (() => void) | undefined;
  const sinal: Sinal = { nivel: 0, mudo: false, quase: false, microfone: "" };
  let teveSom = false, quietos = 0, blocos = 0, quaseEm = -Infinity, melhor = 0, maisAlto = 0;

  let atenta: ReturnType<typeof setInterval> | undefined;
  const fechar = () => {
    fechada = true;
    clearInterval(atenta);
    ouvido.terminate();
    soltar?.();
    liberar?.();
    recentes = [];
  };
  const falhar = (motivo: string) => { if (!fechada) { anotar("erro", { motivo }); fechar(); mudar({ tipo: "erro", motivo }); } };
  const mostrar = () => { if (pronto && som) mudar(pausada ? { tipo: "pausada", interrompivel: pausada === "nome" } : { tipo: "esperando" }); };
  const esperar = () => {
    turno = undefined;
    if (adiada !== undefined) pausada = adiada;
    adiada = undefined;
    recentes = [];
    atencao.zerar();
    ignorar = naFila; // notas de som anterior a este ponto não valem mais
    ouvido.postMessage("zerar");
    mostrar();
  };
  const captar = (sequencia: boolean) => {
    continua = sequencia;
    turno = new Turno(sequencia);
    mudar({ tipo: "captando", inicio: Date.now(), continua });
  };
  const encerrar = () => {
    if (!turno) return;
    const wav = montarWav(recentes), era = continua;
    esperar();
    entregar(wav, era, forte);
  };

  ouvido.onerror = () => falhar("Não consegui abrir a escuta neste navegador.");
  ouvido.onmessage = ({ data }: MessageEvent<Aviso>) => {
    if (fechada) return;
    if (data.tipo === "erro") return falhar(data.motivo);
    if (data.tipo === "pronto") { pronto = true; return mostrar(); }
    naFila--;
    if (ignorar > 0) return void ignorar--;
    if (pausada === true) return;
    if (turno) {
      const passo = turno.passo(data.fala);
      if (passo === "fim") encerrar();
      if (passo === "nada") { anotar("sem pergunta", { continua }); esperar(); }
      return;
    }
    melhor = Math.max(melhor, data.palavra);
    if (data.palavra >= QUASE) quaseEm = blocos;
    const chamada = atencao.chamou(data.palavra), naFala = pausada === "nome";
    // Enquanto ela fala, só uma chamada forte interrompe.
    if (chamada && (chamada === "forte" || !naFala)) {
      forte = chamada === "forte";
      anotar(naFala ? "interrompeu" : "chamou", { nota: +Math.max(melhor, data.palavra).toFixed(2), forte, nivel: +maisAlto.toFixed(4) });
      melhor = 0;
      quaseEm = -Infinity;
      if (naFala) {
        pausada = false; // quando a fala parar, a pausa já terá acabado, e a pergunta não se perde
        recentes = recentes.slice(-ANTES_NA_FALA);
      }
      captar(false);
      if (naFala) interromper();
    }
  };

  const medir = (bloco: Float32Array) => {
    let soma = 0;
    for (const v of bloco) soma += v * v;
    const nivel = Math.sqrt(soma / bloco.length);
    maisAlto = Math.max(maisAlto * 0.98, nivel);
    teveSom ||= nivel >= SEM_SOM;
    quietos = nivel === 0 || (!teveSom && nivel < SEM_SOM) ? quietos + 1 : 0;
    const mudo = quietos >= (teveSom ? QUARTO_QUIETO : 62);
    if (mudo !== sinal.mudo) anotar(mudo ? "microfone sem som" : "som voltou");
    // Duas vezes por segundo basta para a barra; o aviso de "quase" dura 3 s.
    if (++blocos % 6 && mudo === sinal.mudo) return;
    Object.assign(sinal, { nivel: maisAlto, mudo, quase: blocos - quaseEm > 6 && blocos - quaseEm < 40 });
    sinalizar({ ...sinal });
    // De minuto em minuto, só se algo chegou perto do nome.
    if (blocos % 750 === 0) { if (melhor >= 0.05) anotar("perto", { melhor: +melhor.toFixed(2) }); melhor = 0; }
  };

  const ouvir = (parte: Float32Array) => {
    if (!pronto || pausada === true) return; // em pausa, o som é jogado fora
    const junto = new Float32Array(resto.length + parte.length);
    junto.set(resto);
    junto.set(parte, resto.length);
    let i = 0;
    for (; i + BLOCO <= junto.length; i += BLOCO) {
      const bloco = junto.slice(i, i + BLOCO);
      medir(bloco);
      recentes.push(bloco);
      if (!turno && recentes.length > ANTES) recentes.shift();
      if (naFila >= ATRASO && !turno) continue;
      naFila++;
      ouvido.postMessage(bloco);
    }
    resto = junto.slice(i);
  };

  void (async () => {
    // Só uma aba escuta por vez; senão, duas responderiam à mesma chamada. A mais nova assume.
    await new Promise<void>((ok) => {
      navigator.locks.request("cortana-escuta", { steal: true }, () => {
        ok();
        return new Promise<void>((solta) => { liberar = solta; if (fechada) solta(); });
      }).catch(() => { ok(); if (!fechada) { fechar(); mudar({ tipo: "erro", motivo: "A escuta passou para outra aba da Cortana." }); } });
    });
    if (fechada) return;
    try {
      const mic = await abrirMicrofone(ouvir, () => falhar("O microfone foi desconectado."), () => { if (!fechada) mudar({ tipo: "toque" }); });
      if (fechada) return mic.soltar();
      soltar = mic.soltar;
      som = true;
      sinal.microfone = mic.nome;
      anotar("ligada", { microfone: mic.nome });
      anotar("atenta");
      atenta = setInterval(() => anotar("atenta"), ATENTA);
      if (pronto) mostrar(); else mudar({ tipo: "carregando" });
    } catch (erro) {
      falhar(motivoDaFalha(erro));
    }
  })();

  return {
    fechar, encerrar,
    cancelar: () => { if (turno) esperar(); },
    /** Ouve a próxima fala sem exigir o nome. */
    seguir: () => { if (pronto && som && !pausada && !turno) captar(true); },
    pausar(sim: Pausa) {
      // O resumo da manhã pode começar enquanto você fala. A sua frase vai até o fim.
      if (turno) { adiada = sim; return; }
      if (sim === pausada) return;
      pausada = sim;
      resto = new Float32Array(0);
      esperar();
    },
  };
}

const lembrada = () => { try { return localStorage.getItem(GAVETA) === "sim"; } catch { return false; } };
const nuncaEscolheu = () => { try { return localStorage.getItem(GAVETA) === null; } catch { return false; } };
const lembrar = (sim: boolean) => { try { localStorage.setItem(GAVETA, sim ? "sim" : "nao"); } catch { /* sem armazenamento, só não lembra */ } };

export function usarEscuta() {
  const [estado, setEstado] = useState<EstadoEscuta>({ tipo: "desligada" });
  const [sinal, setSinal] = useState<Sinal>({ nivel: 0, mudo: false, quase: false, microfone: "" });
  const atual = useRef<ReturnType<typeof abrir>>(undefined);
  const pausada = useRef<Pausa>(true);
  const interromper = useRef(() => {});
  const destino = useRef<Entrega>(() => {});

  const ligar = useCallback(() => {
    atual.current?.fechar();
    setEstado({ tipo: "permissao" });
    const minha = abrir((e) => {
      if (atual.current !== minha) return;
      if (e.tipo === "erro") atual.current = undefined;
      setEstado(e);
    }, (...entrega) => destino.current(...entrega), setSinal, () => interromper.current());
    atual.current = minha;
    minha.pausar(pausada.current);
  }, []);

  const desligar = useCallback(() => {
    lembrar(false);
    atual.current?.fechar();
    atual.current = undefined;
    setEstado({ tipo: "desligada" });
    anotar("desligada");
  }, []);

  /** Quem liga uma vez encontra ligada na próxima abertura, até desligar. */
  const alternar = useCallback(() => {
    if (atual.current) return desligar();
    lembrar(true);
    ligar();
  }, [desligar, ligar]);

  useEffect(() => {
    // Ao abrir a página, só religa se você já tinha ligado e já permitiu o microfone.
    if (lembrada()) {
      navigator.permissions.query({ name: "microphone" as PermissionName })
        .then((p) => { if (p.state === "granted" && !atual.current && lembrada()) ligar(); }, () => {});
    }
    // Trocou o fone ou o computador acordou: tenta de novo com o microfone que houver.
    const voltar = () => { if (lembrada() && !atual.current && document.visibilityState === "visible") setTimeout(() => { if (lembrada() && !atual.current) ligar(); }, 1_000); };
    navigator.mediaDevices?.addEventListener("devicechange", voltar);
    return () => {
      navigator.mediaDevices?.removeEventListener("devicechange", voltar);
      atual.current?.fechar();
      atual.current = undefined;
    };
  }, [ligar]);

  const pausar = useCallback((sim: Pausa) => { pausada.current = sim; atual.current?.pausar(sim); }, []);
  const entregarPara = useCallback((f: Entrega, parar: () => void) => { destino.current = f; interromper.current = parar; }, []);
  const encerrar = useCallback(() => atual.current?.encerrar(), []);
  const cancelar = useCallback(() => atual.current?.cancelar(), []);
  const seguir = useCallback(() => atual.current?.seguir(), []);

  // Quem nunca escolheu vê o convite; quem já ligou ou desligou, não.
  const convidar = estado.tipo === "desligada" && nuncaEscolheu();
  const dispensar = useCallback(() => { lembrar(false); setEstado({ tipo: "desligada" }); }, []);

  return { estado, sinal, convidar, dispensar, ligada: !["desligada", "erro"].includes(estado.tipo), alternar, ligar, desligar, pausar, entregarPara, encerrar, cancelar, seguir };
}

export type Escuta = ReturnType<typeof usarEscuta>;

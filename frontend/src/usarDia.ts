// O dia do painel Tarefas: lê do motor, lê de novo quando algo muda e leva os cliques.
// Uma leitura que falha não apaga o que já estava na tela: só avisa.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DiaNaTela, Roteiro, Vencimento } from "./motor/tarefas";
import { buscar, pedir, type Cortana } from "./usarCortana";

/** Leva um clique ao motor e diz se valeu. `marca`: o que já aparece feito, ou por fazer, antes da resposta. */
export type Fazer = (caminho: "tarefa" | "vencimento" | "roteiro" | "refeicao", corpo: object, marca?: [id: string, feito: boolean]) => Promise<boolean>;
export const marcaDa = (tarefa: number) => `tarefa-${tarefa}`;
export const marcaDoVencimento = (v: Vencimento) => `vencimento-${v.numero}-${v.data}`;

const NENHUM: Roteiro[] = [];
let ultimo: DiaNaTela | undefined; // reabrir o painel mostra na hora o que ele já tinha lido

export function usarDia({ conexao, conversa }: Cortana) {
  const [lidos, setLidos] = useState(ultimo);
  const [falha, setFalha] = useState<string>(); // não deu para ler
  const [recusa, setRecusa] = useState<string>(); // o clique não valeu
  const [marcas, setMarcas] = useState<Record<string, boolean>>({});
  const [andando, setAndando] = useState(0);
  const [agora, setAgora] = useState(() => new Date());
  const pedida = useRef(0), mostrada = useRef(0);

  const ler = useCallback(async () => {
    const vez = ++pedida.current;
    // Duas leituras podem se cruzar: a mais antiga nunca cobre a mais nova.
    const mostrar = (dia: DiaNaTela | undefined, erro?: string) => {
      if (vez < mostrada.current) return;
      mostrada.current = vez;
      if (dia) setLidos(ultimo = dia);
      setFalha(erro);
    };
    await buscar<DiaNaTela>("dia").then((d) => mostrar(d), (e: Error) => mostrar(undefined, e.message));
  }, []);

  // O motor manda o estado inteiro a cada mudança: pela conversa, pela agenda ou por outra tela.
  useEffect(() => {
    if (conexao !== "conectada") return;
    const espera = setTimeout(() => void ler(), 120);
    return () => clearTimeout(espera);
  }, [conversa.mensagens, conexao, ler]);
  useEffect(() => {
    const conferir = () => { if (document.visibilityState === "visible") { setAgora(new Date()); void ler(); } };
    const relogio = setInterval(() => setAgora(new Date()), 15_000), releitura = setInterval(conferir, 60_000);
    document.addEventListener("visibilitychange", conferir);
    return () => { clearInterval(relogio); clearInterval(releitura); document.removeEventListener("visibilitychange", conferir); };
  }, [ler]);

  const fazer: Fazer = useCallback(async (caminho, corpo, marca) => {
    setRecusa(undefined);
    setAndando((n) => n + 1);
    if (marca) setMarcas((m) => ({ ...m, [marca[0]]: marca[1] }));
    const erro = await pedir(caminho, corpo).then(() => undefined, (e: Error) => e.message);
    setRecusa(erro);
    await ler();
    if (marca) setMarcas(({ [marca[0]]: _, ...resto }) => resto);
    setAndando((n) => n - 1);
    return !erro;
  }, [ler]);

  const { roteiros = NENHUM } = conversa;
  const vistos = useMemo(() => ({
    dados: lidos && {
      ...lidos, tarefas: Array.isArray(lidos.tarefas) ? lidos.tarefas.map((t) => ({ ...t, feita: marcas[marcaDa(t.numero)] ?? t.feita })) : lidos.tarefas,
      vencimentos: Array.isArray(lidos.vencimentos) ? lidos.vencimentos.map((v) => ({ ...v, resolvido: marcas[marcaDoVencimento(v)] ?? v.resolvido })) : lidos.vencimentos,
    },
    roteiros: roteiros.map((r) => ({ ...r, blocos: r.blocos.map((b) => b.id in marcas ? { ...b, feito: marcas[b.id] || undefined } : b) as Roteiro["blocos"] })),
  }), [lidos, roteiros, marcas]);

  return { ...vistos, falha, recusa, agora, fazer, marcas, ocupado: andando > 0, ligada: conexao === "conectada" };
}

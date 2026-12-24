// O USO DO PLANO DO CLAUDE. Cada resposta traz quanto do limite já foi gasto, na
// janela de 5 horas e na semana. O limite é um só para a Cortana e para o resto que
// usa a mesma conta; quando acaba, ela para de responder até renovar.

export type Janela = { uso: number; volta: number }; // de 0 a 100; quando renova, em ms
export type Plano = { cinco?: Janela; semana?: Janela; lido: number };

const AVISAR = 85; // por cento
const HORA = 3_600_000;

/** O SDK ainda não descreve este campo: o que vier diferente é ignorado, sem derrubar a resposta. */
function janela(v: unknown): Janela | undefined {
  const { utilization: u, resetsAt: r } = (v ?? {}) as { utilization?: unknown; resetsAt?: unknown };
  return typeof u === "number" && typeof r === "number" && u >= 0 && r > 0 ? { uso: Math.round(u * 100), volta: r * 1000 } : undefined;
}

export function lerPlano(info: unknown, agora = Date.now()): Plano | undefined {
  const j = (info as { unifiedWindows?: Record<string, unknown> } | undefined)?.unifiedWindows;
  const cinco = janela(j?.five_hour), semana = janela(j?.seven_day);
  return cinco || semana ? { ...(cinco && { cinco }), ...(semana && { semana }), lido: agora } : undefined;
}

/** Um aviso por janela, quando ela está perto do fim. */
export function avisosDoPlano(p: Plano): { id: string; texto: string; ate: number }[] {
  return ([["cinco", "das 5 horas", p.cinco], ["semana", "da semana", p.semana]] as const).flatMap(([id, nome, j]) => (j && j.uso >= AVISAR && j.volta > p.lido
    ? [{ id: `plano-${id}-${Math.round(j.volta / HORA)}`, ate: j.volta, texto: `O limite ${nome} do seu plano do Claude está em ${j.uso}%. Se acabar, eu paro de responder até ${new Date(j.volta).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.` }] : []));
}

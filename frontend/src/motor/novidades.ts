// O que merece chamar o usuário quando ele está em outra janela, e a linha do dia.
// Regras puras, sem tela e sem rede.

import type { Conversa, Dia } from "./conversa";

export type Novidade = { id: string; titulo: string; texto: string };

/** Compara a conversa de antes com a de agora. O que já estava lá ao abrir a tela não é novidade. */
export function novidades(antes: Conversa, agora: Conversa): Novidade[] {
  if (!antes.carregada || !agora.carregada) return [];
  const novos = <T extends { id: string }>(a: T[], b: T[]) => b.filter((x) => !a.some((y) => y.id === x.id));
  const lista: Novidade[] = [
    // E-mail é um sinal discreto no sino, não interrompe.
    ...novos(antes.avisos, agora.avisos).filter((a) => a.tipo !== "email").map((a) => ({ id: a.id, titulo: "Cortana", texto: a.texto })),
    ...novos(antes.pedidos, agora.pedidos).map((p) => ({ id: p.id, titulo: "Esperando o seu Aprovar", texto: p.titulo })),
  ];
  // O texto da resposta não vai: a notificação pode aparecer com a tela bloqueada.
  if (antes.execucao && !agora.execucao) {
    const falhou = agora.mensagens.at(-1)?.de === "aviso";
    lista.push({ id: antes.execucao.id, titulo: "Cortana", texto: falhou ? "A resposta não terminou." : "Sua resposta está pronta." });
  }
  return lista;
}

const hora = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const falta = (ms: number) => { const m = Math.ceil(ms / 60_000), h = Math.floor(m / 60); return [h && `${h} h`, (m % 60 || !h) && `${m % 60} min`].filter(Boolean).join(" "); };

/** A hora vem antes: no celular, um título comprido é cortado no fim. */
export function linhaDoDia(dia: Dia | undefined, agora: Date): string {
  if (!dia) return "";
  if (!dia.lido) return "Agenda ainda não lida";
  if (dia.atual && dia.atual.ate > agora.getTime()) return `Agora, até ${hora(new Date(dia.atual.ate))}: ${dia.atual.titulo}`;
  if (!dia.proximo || dia.proximo.de <= agora.getTime()) return dia.proximo ? "" : "Sem compromissos nos próximos 7 dias";
  const de = new Date(dia.proximo.de), { titulo } = dia.proximo;
  const dias = Math.round((new Date(de).setHours(0, 0, 0, 0) - new Date(agora).setHours(0, 0, 0, 0)) / 86_400_000);
  if (!dias) return `Em ${falta(de.getTime() - agora.getTime())}, às ${hora(de)}: ${titulo}`;
  const quando = dias === 1 ? "amanhã" : de.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  return `${quando[0].toUpperCase()}${quando.slice(1)}, às ${hora(de)}: ${titulo}`;
}

/** Quando a janela do plano renova. */
export function renovacao(volta: number, agora: Date): string {
  const d = new Date(volta);
  return d.toDateString() === agora.toDateString() ? `Renova às ${hora(d)}` : `Renova ${d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })}, às ${hora(d)}`;
}

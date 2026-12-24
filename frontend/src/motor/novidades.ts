// O que merece chamar o usuário quando ele está em outra janela, e a linha do dia.
// Regras puras, sem tela e sem rede.

import type { Conversa, Dia } from "./conversa";
import { chave, diaEHora, maiuscula } from "./tarefas.ts";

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
  const { de, titulo } = dia.proximo, quando = diaEHora(de, agora);
  return `${chave(new Date(de)) === chave(agora) ? `Em ${falta(de - agora.getTime())}, ${quando}` : maiuscula(quando)}: ${titulo}`;
}

/** Quando a janela do plano renova. */
export const renovacao = (volta: number, agora: Date) => `Renova ${diaEHora(volta, agora)}`;

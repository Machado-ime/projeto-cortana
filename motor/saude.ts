// DE ONDE VÊM OS DADOS DO PAINEL SAÚDE. Os de verdade chegam do telefone (recebidos.ts).
// Até a primeira medida chegar, a tela mostra os daqui, inventados, e diz isso.
// Nada daqui vai para o Claude: não há ferramenta que leia saúde, e o painel não usa IA.

import type { DiaDeSaude, Fase, SaudeNaTela, Sono, Trecho } from "../frontend/src/motor/saude.ts";
import { dormido } from "../frontend/src/motor/saude.ts";
import { chave, maisDias } from "../frontend/src/motor/tarefas.ts";

export type FonteDeSaude = {
  nome: string;
  /** Os dados não são dele, e a tela precisa dizer isso. */
  exemplo: boolean;
  /** Quando o telefone mandou alguma coisa pela última vez. */
  recebido?: number;
  /** Os dias em ordem, sem pular nenhum, até hoje. O que não foi medido fica de fora do dia. */
  ler(quantos: number, agora: Date): Promise<DiaDeSaude[]>;
};

/** Vai nas regras dela enquanto a origem for de exemplo. Sem isto, ela explica um número inventado como se fosse dele. */
export const AVISO_DO_EXEMPLO = "# Painel Saúde\n\nAinda não chegou nenhuma medida do relógio do usuário: os números do relógio no painel Saúde da tela são inventados, e você não os vê. Se ele citar um número de lá, diga primeiro que é inventado e não o interprete. Um número que ele mediu de verdade é outra coisa: responda normalmente. Para ligar o relógio, no computador, ele diz \"abre a saúde\" e toca em \"Ligar o relógio\"; a tela mostra os passos, e você não inventa outros.\n\n";
export const AVISO_DOS_REAIS = "# Painel Saúde\n\nO painel Saúde da tela mostra o que o relógio do usuário mediu, e você não vê nada disso. Se ele perguntar por uma medida, diga que ela está no painel (a frase \"abre a saúde\" o abre) e não invente número. Se ele contar um valor, converse normalmente, sem dar diagnóstico. Se as medidas pararem de chegar, o painel diz o que fazer no telefone. Trocar de telefone, desligar e apagar as medidas ficam em \"Relógio e telefone\", no fim do painel, no computador.\n\n";

export const AVISO_DO_DESLIGADO = "# Painel Saúde\n\nO usuário tirou o painel Saúde da tela, por enquanto. As medidas do relógio que já chegaram continuam guardadas, e você não as vê. Não ofereça abrir a Saúde; se ele perguntar por ela, diga que está desativada a pedido dele. Se ele contar um valor, converse normalmente, sem dar diagnóstico.\n\n";
export const AVISO_DA_PAUSA = "O usuário desligou o recebimento das medidas do relógio, então nada novo chega. Para voltar, no computador, ele toca em \"Ligar de novo\" no painel Saúde.\n\n";

/** 30 dias na tela, e mais 28 antes deles para saber o costume. */
export const DIAS = 58;

export async function lerSaude(fonte: FonteDeSaude, agora = new Date(), pausado = false): Promise<SaudeNaTela> {
  return { origem: { nome: fonte.nome, exemplo: fonte.exemplo, em: agora.getTime(), ...(fonte.recebido && { recebido: fonte.recebido }), ...(pausado && { pausado: true as const }) }, dias: await fonte.ler(DIAS, agora) };
}

/** Sorteio que dá sempre o mesmo resultado para o mesmo dia: o exemplo não muda ao reabrir a tela. */
function sorteio(texto: string): (de: number, ate: number) => number {
  let s = 2166136261;
  for (const c of texto) s = Math.imul(s ^ c.charCodeAt(0), 16777619);
  return (de, ate) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return de + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (ate - de);
  };
}
const inteiro = Math.round, decimo = (n: number) => Math.round(n * 10) / 10;
const relogio = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(inteiro(m) % 60).padStart(2, "0")}`;

/** Ciclos de uns 90 minutos: mais sono profundo no começo da noite, mais REM no fim. */
function noite(s: ReturnType<typeof sorteio>, curta: boolean): Sono {
  const trechos: Trecho[] = [], ciclos = curta ? 3 : 5;
  const por = (fase: Fase, minutos: number) => trechos.push({ fase, minutos: inteiro(minutos) });
  por("acordado", s(4, 14));
  for (let c = 0; c < ciclos; c++) {
    por("leve", s(24, 38));
    por("profundo", Math.max(5, s(26, 38) - c * 7));
    por("leve", s(10, 20));
    por("rem", s(8, 14) + c * 5);
    if (s(0, 1) > 0.5) por("acordado", s(2, 7));
  }
  return { de: relogio(22 * 60 + s(35, 85) + (curta ? 60 : 0)), trechos };
}

function inventar(data: string, n: number, agora: Date): DiaDeSaude {
  const s = sorteio(data), semana = new Date(`${data}T12:00`).getDay(), hoje = data === chave(agora);
  const cansado = n === 0 || n === 9, semRelogio = n === 5 || n === 19; // uma noite ruim agora e outra antes; dois dias sem usar o relógio
  const limite = hoje ? agora.getHours() : 23;
  const dia: DiaDeSaude = { data, valores: {}, batimentos: [], treinos: [] };
  if (n % 3 === 1) Object.assign(dia, { minima: inteiro(s(73, 80)) }), dia.valores.pressao = inteiro(s(113, 123));
  if (n % 3 === 0) dia.valores.peso = decimo(75 + n * 0.02 + s(-0.4, 0.4));
  if (semRelogio) return dia;

  dia.sono = noite(s, cansado);
  const treina = !cansado && [1, 3, 5].includes(semana), inicio = 18 * 60 + inteiro(s(0, 40)), repouso = inteiro(s(55, 60) + (cansado ? 8 : 0));
  Object.assign(dia.valores, {
    repouso, variabilidade: inteiro(s(48, 62) - (cansado ? 17 : 0)), oxigenio: inteiro(s(95.6, 98.4)), respiracao: decimo(s(13.6, 15.2)), sono: dormido(dia.sono),
    passos: inteiro((s(5200, 8800) + (treina ? 3400 : 0)) * (hoje ? Math.min(1, Math.max(0, agora.getHours() - 6) / 15) : 1)),
  });
  if (treina && limite >= 19) dia.treinos.push({ nome: semana === 3 ? "Bicicleta" : "Corrida", de: relogio(inicio), minutos: inteiro(s(32, 52)), kcal: inteiro(s(290, 430)), media: inteiro(s(138, 152)) });
  for (let hora = 0; hora <= limite; hora++) {
    const dormindo = hora < 6, treino = hora === 18 && dia.treinos.length > 0, menor = repouso + inteiro(dormindo ? s(-4, 1) : s(5, 14));
    dia.batimentos.push({ hora, menor, maior: treino ? inteiro(s(164, 176)) : menor + inteiro(dormindo ? s(6, 13) : s(18, 42)) });
  }
  return dia;
}

export const EXEMPLO: FonteDeSaude = {
  nome: "Exemplo", exemplo: true,
  async ler(quantos, agora) {
    const hoje = chave(agora);
    return Array.from({ length: quantos }, (_, i) => inventar(maisDias(hoje, i + 1 - quantos), quantos - 1 - i, agora));
  },
};

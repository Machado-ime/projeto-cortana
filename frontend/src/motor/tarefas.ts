// O PAINEL TAREFAS, sem tela e sem rede: o formato do que o motor manda e as regras que juntam
// a lista, os vencimentos, a agenda, o plano, os projetos e as refeições em um dia só.

/** Um compromisso da agenda. `livre`: está nela, mas não ocupa o horário. */
export type Evento = { dia: string; de: string; ate: string; titulo: string; diaTodo?: true; livre?: true };
/** Como sai de "tarefas.py json". `volta`: quando a que se repete, já feita hoje, cai de novo. */
export type Tarefa = {
  numero: number; descricao: string; feita: boolean; prazo: string | null; volta: string | null; lembrete: string | null;
  repete: string | null; dias: number[] | null; ultimas: { dia: string; feita: boolean }[];
};
/** Como sai de "vencimentos.py json": o que vence nestes dias, o que já venceu e o que foi resolvido hoje. */
export type Vencimento = { numero: number; nome: string; data: string; repete: string | null; resolvido: boolean };
/** Uma tarefa aberta do OpenProject. `contem`: tem outras dentro, então não é um passo que se faça. */
export type Passo = { numero: number; titulo: string; projeto: string; tipo: string; estado: string; inicio: string | null; prazo: string | null; progresso: number; com?: string; contem?: true };
export type Refeicoes = { falha: string } | {
  agora: string; hoje: { nome: string; itens: string[] }[]; planejadas: { dia: string; nome: string; prato: string }[];
  /** `faltam`: algum item não tem o valor, então a soma é "pelo menos" isso. */
  /** A última vez de cada refeição ainda vazia hoje. O `codigo` grava a mesma coisa hoje. */
  anteriores?: { nome: string; dia: string; itens: string[]; kcal: number; codigo: string }[];
  total?: { kcal: number; proteina: number; faltam: boolean }; metas: { nutriente: string; texto: string; situacao: string }[];
};
/** O que a Nutrição entendeu de uma frase, antes de gravar. Sem `codigo`, faltou dizer algo, e `notas` traz o quê. */
export type Entendida = { codigo?: string; itens: string[]; notas: string[] };
/** O que /motor/dia devolve. O que não pôde ser lido vem com `falha`, nunca vazio. */
export type DiaNaTela = {
  hoje: string; agenda: { em?: number; aviso?: string; falha?: string; compromissos: Evento[] };
  tarefas: Tarefa[] | { falha: string }; vencimentos?: Vencimento[] | { falha: string }; projetos?: { em: number; tarefas: Passo[] }; refeicoes?: Refeicoes;
};
/** Um horário do plano do dia, no estado do motor. `conflito`: um compromisso entrou por cima depois. `levado`: foi para outro dia. `vezes`: quantas já foi adiado. */
export type Bloco = { id: string; de: string; ate: string; titulo: string; tipo: "compromisso" | "tarefa" | "projeto" | "outro"; passo?: string; tarefa?: number; projeto?: number; feito?: true; conflito?: true; levado?: true; vezes?: number };
export type Roteiro = { dia: string; estado: "proposta" | "aprovado"; substitui?: true; foco?: string; blocos: Bloco[]; fora: { titulo: string; motivo: string }[]; avisos: string[] };

// ---------- datas e horas ----------

const NOMES = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]; // a mesma ordem do Python
const data = (dia: string) => { const [a, m, d] = dia.split("-").map(Number); return new Date(a, m - 1, d); };
export const chave = (d: Date) => d.toLocaleDateString("en-CA"); // 2026-12-24
export const maisDias = (dia: string, n: number) => { const d = data(dia); d.setDate(d.getDate() + n); return chave(d); };
const semana = (dia: string) => (data(dia).getDay() + 6) % 7;
export const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
export const minutosDe = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const duracao = (m: number) => [Math.floor(m / 60) && `${Math.floor(m / 60)} h`, (m % 60 || m < 60) && `${m % 60} min`].filter(Boolean).join(" ");
export const porExtenso = (dia: string) => data(dia).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
/** "ontem", "hoje", "amanhã" ou "sex 25/12". O ano só aparece quando muda. */
export function nomeDoDia(dia: string, hoje: string): string {
  if (dia === hoje) return "hoje";
  if (dia === maisDias(hoje, 1)) return "amanhã";
  if (dia === maisDias(hoje, -1)) return "ontem";
  const [a, m, d] = dia.split("-");
  return `${NOMES[semana(dia)].slice(0, 3)} ${d}/${m}${a === hoje.slice(0, 4) ? "" : `/${a}`}`;
}
/** "às 14:05", "ontem, às 14:05" ou "sex 25/12, às 14:05". Só para o que é lido na hora: guardado, o "ontem" envelhece. */
export function diaEHora(ms: number, agora = new Date()): string {
  const d = new Date(ms), dia = nomeDoDia(chave(d), chave(agora));
  return `${dia === "hoje" ? "" : `${dia}, `}às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

/** Na ordem do dia. O nome curto cabe embaixo da bolinha. */
export const REFEICOES: [nome: string, curto: string][] = [["café da manhã", "café"], ["colação", "colação"], ["almoço", "almoço"], ["lanche", "lanche"], ["jantar", "jantar"], ["ceia", "ceia"]];
export const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const quandoVence = (v: Vencimento, hoje: string) => `${v.data < hoje ? "venceu" : "vence"} ${nomeDoDia(v.data, hoje)}`;

// ---------- o dia montado ----------

/** Uma linha do tempo. Um item do plano traz `bloco`; uma tarefa com hora de avisar, `tarefa`. */
export type Momento = { id: string; tipo: Bloco["tipo"]; de: string; ate?: string; titulo: string; lugar?: string; passo?: string; feito: boolean; livre?: true; conflito?: true; bloco?: Bloco; tarefa?: Tarefa };
export type DiaMontado = { roteiro?: Roteiro; diaTodo: string[]; linha: Momento[]; vencem: Vencimento[]; lista: Tarefa[]; repetem: Tarefa[]; outras: Tarefa[]; feitas: number; total: number };

/** A tarefa que se repete cai neste dia? A vez de agora vale mesmo atrasada. */
function cai(t: Tarefa, dia: string, hoje: string): boolean {
  const vez = t.feita && dia !== hoje ? t.volta! : t.prazo!;
  return dia === hoje ? t.feita || vez <= dia : vez === dia || (vez < dia && !!t.dias?.includes(semana(dia)));
}
/** Marcar vale para a vez de agora: a de um dia mais à frente ainda não pode. */
export const podeMarcar = (t: Tarefa, dia: string, hoje: string) => dia === hoje || (!t.feita && t.prazo === dia) || !t.repete;

/** A feita fica no lugar em que estava: a linha não foge de quem acabou de clicar nela. */
const porPrazo = (a: Tarefa, b: Tarefa) => (a.prazo ?? "9").localeCompare(b.prazo ?? "9") || a.numero - b.numero;

export function montarDia(dados: DiaNaTela, roteiros: Roteiro[], dia: string): DiaMontado {
  const { hoje } = dados, tarefas = Array.isArray(dados.tarefas) ? dados.tarefas : [];
  const roteiro = roteiros.find((r) => r.dia === dia);
  const meus = (roteiro?.blocos ?? []).filter((b) => b.tipo !== "compromisso"), blocos = meus.filter((b) => !b.levado);
  // Uma tarefa que já tem horário no plano, ou que foi dele para amanhã, não aparece de novo embaixo.
  const noPlano = new Set(roteiro?.estado === "aprovado" ? meus.map((b) => b.tarefa) : []);
  const soltas = tarefas.filter((t) => !noPlano.has(t.numero));
  const doDia = soltas.filter((t) => t.repete ? cai(t, dia, hoje) : dia === hoje ? t.feita || (t.prazo ?? "9") <= hoje || t.lembrete?.slice(0, 10) === hoje : !t.feita && (t.prazo === dia || t.lembrete?.slice(0, 10) === dia));
  // A que se repete avisa na mesma hora em todos os dias dela; a data guardada é só a da vez de agora.
  const horaDa = (t: Tarefa) => t.repete || t.lembrete?.slice(0, 10) === dia ? t.lembrete?.slice(11, 16) : undefined;
  const comHora = doDia.filter(horaDa), semHora = doDia.filter((t) => !horaDa(t)).sort(porPrazo);
  const eventos = dados.agenda.compromissos.filter((e) => e.dia === dia);
  const vencem = (Array.isArray(dados.vencimentos) ? dados.vencimentos : []).filter((v) => v.data === dia || (dia === hoje && v.data < hoje));
  const linha: Momento[] = [
    ...eventos.filter((e) => !e.diaTodo).map((e, n) => {
      const [, titulo, lugar] = /^(.+?)(?: \[([^\]]+)\])?$/.exec(e.titulo) ?? [, e.titulo]; // o lugar vem entre colchetes
      return { id: `agenda-${n}-${e.de}`, tipo: "compromisso" as const, de: e.de, ate: e.ate, titulo, lugar, feito: false, ...(e.livre && { livre: true as const }) };
    }),
    ...blocos.map((b) => ({ id: b.id, tipo: b.tipo, de: b.de, ate: b.ate, titulo: b.titulo, passo: b.passo, feito: !!b.feito, conflito: b.conflito, bloco: b })),
    ...comHora.map((t) => ({ id: `tarefa-${t.numero}`, tipo: "tarefa" as const, de: horaDa(t)!, titulo: t.descricao, feito: t.feita, tarefa: t })),
  ].sort((a, b) => a.de.localeCompare(b.de) || Number(b.tipo === "compromisso") - Number(a.tipo === "compromisso"));
  // Uma proposta ainda não é compromisso com nada: só conta depois de aprovada.
  const marcaveis = [...(roteiro?.estado === "aprovado" ? blocos.map((b) => !!b.feito) : []), ...doDia.map((t) => t.feita), ...vencem.map((v) => v.resolvido)];
  return {
    roteiro, linha, repetem: semHora.filter((t) => t.repete), diaTodo: eventos.filter((e) => e.diaTodo).map((e) => e.titulo),
    vencem, lista: semHora.filter((t) => !t.repete),
    outras: soltas.filter((t) => !doDia.includes(t) && !t.feita).sort(porPrazo),
    feitas: marcaveis.filter(Boolean).length, total: marcaveis.length,
  };
}

/** O que ocupa este minuto e o que vem depois, sem contar o que já foi feito nem o que é livre. */
export function agoraEDepois(linha: Momento[], minuto: number): { agora?: Momento; depois?: Momento } {
  const vale = linha.filter((m) => !m.feito && !m.livre);
  return { agora: vale.find((m) => m.ate && minutos(m.de) <= minuto && minutos(m.ate) > minuto), depois: vale.find((m) => minutos(m.de) > minuto) };
}

export const NOITE = 20 * 60; // daqui em diante, o que sobrou já é assunto de amanhã
export type Sobra = { id: string; dia: string; titulo: string; bloco?: Bloco; tarefa?: Tarefa };

/** O que ficou sem fazer e pede uma decisão: de dia, só o do último plano; à noite, também o de hoje. */
export function sobras(dados: DiaNaTela, roteiros: Roteiro[], minuto: number): { para: string; itens: Sobra[] } {
  const { hoje } = dados, amanha = maisDias(hoje, 1), noite = minuto >= NOITE, adiante = roteiros.filter((r) => r.dia >= hoje).flatMap((r) => r.blocos);
  const resolvido = (b: Bloco) => b.tarefa ? Array.isArray(dados.tarefas) && !dados.tarefas.some((t) => t.numero === b.tarefa && !t.feita) : !!b.projeto && !!dados.projetos && !dados.projetos.tarefas.some((p) => p.numero === b.projeto);
  const repetido = (b: Bloco) => adiante.some((x) => x !== b && !x.levado && (b.tarefa ? x.tarefa === b.tarefa : b.projeto ? x.projeto === b.projeto : x.titulo === b.titulo));
  const blocos = roteiros.filter((r) => r.estado === "aprovado" && (r.dia < hoje || (noite && r.dia === hoje))).flatMap((r) => r.blocos
    .filter((b) => b.tipo !== "compromisso" && !b.feito && !b.levado && !resolvido(b) && (r.dia < hoje ? !repetido(b) : minutos(b.ate) <= minuto))
    .map((b): Sobra => ({ id: b.id, dia: r.dia, titulo: b.titulo, bloco: b })));
  const tarefas = noite ? montarDia(dados, roteiros, hoje).lista.filter((t) => !t.feita && t.prazo && t.prazo <= hoje && !blocos.some((s) => s.bloco!.tarefa === t.numero)) : [];
  return { para: noite ? amanha : hoje, itens: [...blocos, ...tarefas.map((t) => ({ id: `tarefa-${t.numero}`, dia: hoje, titulo: t.descricao, tarefa: t }))] };
}

/** Os próximos passos de cada projeto, do mais urgente ao menos. */
export function porProjeto(passos: Passo[], hoje: string, quantos = 2): { nome: string; passos: Passo[]; mais: number }[] {
  const peso = (p: Passo) => `${p.prazo && p.prazo <= maisDias(hoje, 7) ? 0 : (p.inicio ?? "") > hoje ? 3 : p.progresso || /execu|andamento|progress/i.test(p.estado) ? 1 : 2}${p.prazo ?? "9"}`;
  const grupos = new Map<string, Passo[]>();
  for (const p of passos.filter((x) => !x.contem).sort((a, b) => peso(a).localeCompare(peso(b)) || a.numero - b.numero)) grupos.set(p.projeto, [...(grupos.get(p.projeto) ?? []), p]);
  return [...grupos].map(([nome, seus]) => ({ nome, passos: seus.slice(0, quantos), mais: Math.max(0, seus.length - quantos) }));
}

// ---------- o que você digita ----------

export type Parte = "dia" | "hora" | "repete";
export type Frase = { descricao: string; dia: string | null; hora?: string; repete?: string; lido: Parte[] };

const simples = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const DIA = "seg(?:unda)?|ter(?:ca)?|qua(?:rta)?|qui(?:nta)?|sex(?:ta)?|sab(?:ado)?|dom(?:ingo)?";
const FIM: Record<Parte, RegExp> = {
  repete: new RegExp(`(?:^| )(?:(todo dia|todos os dias)|(?:nos |em )?(dias uteis)|(toda semana|todo mes)|(?:tod[oa]s? (?:[ao]s? )?)?((?:${DIA})(?:(?:, ?| e )(?:${DIA}))+)|tod[oa]s? (?:[ao]s? )?(${DIA})s?)$`),
  // Antes da hora pode vir o começo de um período: "das 14h às 15h".
  hora: /(?:^| )(?:(?:(?=d[ae]|\d+[h:])(das |de )?(\d{1,2})(?::(\d{2})|h(\d{2})?)?(?: ?- ?| (?:as|a|ate) ))?(as |a )?(\d{1,2})(?::(\d{2})|h(\d{2})?)|(?:ao )?(meio-dia))$/,
  dia: new RegExp(`(?:^| )(?:(?:ate|para|pra|em|n[ao]|dia) )*(?:(hoje|depois de amanha|amanha)|(${DIA})(?:-feira)?|(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}))?)$|(?:^| )dia (\\d{1,2})$`),
};
const existe = (a: number, m: number, d: number) => { const x = new Date(a, m - 1, d); return x.getMonth() === m - 1 && x.getDate() === d ? chave(x) : undefined; };

/**
 * Entende o fim de "dentista sexta 14h" e "estudar todo dia às 19h". Só o fim: em "ler a
 * prova de sexta", a sexta faz parte da tarefa. Sem dia escrito, vale o dia aberto no painel.
 * Em "aula das 14h às 15h", avisa às 14h e o período continua escrito na tarefa.
 */
export function lerFrase(texto: string, aberto: string, agora: Date, ignorar: Parte[] = []): Frase {
  let palavras = texto.normalize("NFC").trim().split(/\s+/);
  const hoje = chave(agora), lido: Parte[] = [];
  let periodo = "", dia: string | undefined, hora: string | undefined, repete: string | undefined, dias: number[] | undefined;
  const proximo = (alvos: number[], desde: string) => { let d = desde; while (!alvos.includes(semana(d))) d = maisDias(d, 1); return d; };
  const numeroDo = (nome: string) => NOMES.findIndex((n) => simples(n).startsWith(nome.slice(0, 3)));
  const ler: Record<Parte, (m: RegExpExecArray) => boolean> = {
    repete: (m) => {
      const nomes = m[4] ?? m[5];
      dias = m[1] ? [0, 1, 2, 3, 4, 5, 6] : m[2] ? [0, 1, 2, 3, 4] : nomes ? nomes.split(/, ?| e /).map(numeroDo) : undefined;
      repete = m[1] ? "todo dia" : m[2] ? "dias úteis" : m[3] ? m[3].replace("mes", "mês") : nomes;
      return true;
    },
    hora: (m) => {
      const [, das, de, deMin, deMin2, as, ate, ateMin, ateMin2, meioDia] = m;
      const h = Number(meioDia ? 12 : de ?? ate), min = Number((de ? deMin ?? deMin2 : ateMin ?? ateMin2) ?? 0);
      // "estudar 2h" é duração; "às 2h" é horário.
      if (h > 23 || min > 59 || (h < 6 && das !== "das " && !as && !(de ? deMin : ateMin))) return false;
      if (de && h * 60 + min >= Number(ate) * 60 + Number(ateMin ?? ateMin2 ?? 0)) return false;
      hora = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
      return true;
    },
    dia: (m) => {
      const [ano, mes, d] = hoje.split("-").map(Number);
      if (m[1]) dia = maisDias(hoje, { hoje: 0, amanha: 1 }[m[1]] ?? 2);
      else if (m[2]) dia = proximo([numeroDo(m[2])], maisDias(hoje, 1));
      else if (m[3]) { // 10/01 escrito em dezembro é o janeiro que vem
        const neste = existe(Number(m[5] ?? ano), Number(m[4]), Number(m[3]));
        dia = m[5] || !neste || neste >= hoje ? neste : existe(ano + 1, Number(m[4]), Number(m[3]));
      } else dia = Number(m[6]) >= d ? existe(ano, mes, Number(m[6])) : existe(mes === 12 ? ano + 1 : ano, (mes % 12) + 1, Number(m[6]));
      return dia !== undefined;
    },
  };
  for (let achou = true; achou && palavras.length > 1;) {
    achou = false;
    for (const parte of ["repete", "hora", "dia"] as const) {
      if (lido.includes(parte) || ignorar.includes(parte)) continue;
      const m = FIM[parte].exec(palavras.map(simples).join(" "));
      if (!m) continue;
      const resto = palavras.slice(0, palavras.length - m[0].trim().split(" ").length);
      if (!resto.length || /^(d[aeo]s?|e)$/.test(simples(resto.at(-1)!)) || !ler[parte](m)) continue;
      if (parte === "hora" && m[2]) periodo = ` ${palavras.slice(resto.length).join(" ")}`;
      palavras = resto;
      lido.push(parte);
      achou = true;
      break;
    }
  }
  const passou = (d: string) => d === hoje && !!hora && minutos(hora) <= minutosDe(agora);
  let quando = dia ?? aberto;
  if (dias) { quando = proximo(dias, quando); if (passou(quando)) quando = proximo(dias, maisDias(quando, 1)); }
  else if (!dia && passou(quando)) quando = maisDias(quando, 1); // "ligar 9h", escrito às 15h, é amanhã
  return { descricao: palavras.join(" ").replace(/[,;]$/, "") + periodo, dia: quando, hora, repete, lido };
}

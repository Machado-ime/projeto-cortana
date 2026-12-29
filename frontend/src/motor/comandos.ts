// OS COMANDOS DA PRÓPRIA TELA: "abre as tarefas", "fecha", "desliga a voz". Escritos ou falados, são
// obedecidos aqui mesmo, na hora, sem ir para a conversa. Só vale a frase inteira: com qualquer palavra
// a mais, é assunto para ela.

import { SAUDE_NA_TELA } from "./saude.ts";

export type Destino = "projetos" | "tarefas" | "sistema" | "configuracoes" | "agenda" | "nutricao" | "saude" | "agentes" | "avisos";
export type Comando = { faz: "abrir"; destino: Destino } | { faz: "voz" | "escuta" | "openproject"; ligar: boolean } | { faz: "conversa"; abrir: boolean } | { faz: "fechar" | "parar" | "repetir" | "nova" };

const ABREVIADAS: Record<string, string> = { hj: "hoje", amn: "amanha", amnh: "amanha", q: "que", oq: "oque", vc: "voce", pf: "por favor", pfv: "por favor", pfvr: "por favor" };

/** Sem acento, pontuação, cumprimento, nem o "Cortana" que a voz às vezes entende como "cortando". */
export function normalizar(texto: string): string {
  const palavras = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[.,;:!?…"]+/g, " ").trim().split(/\s+/);
  return palavras.map((p) => ABREVIADAS[p] ?? p).join(" ")
    .replace(/^(?:(?:oi|ola|ei|opa|bom dia|boa tarde|boa noite|cortana|cortando)(?: |$))+/, "").replace(/(?: por favor| cortana)+$/, "");
}

const DESTINOS = new Map(Object.entries<Destino>({
  tarefas: "tarefas", "lista de tarefas": "tarefas", "tarefas de hoje": "tarefas", projetos: "projetos", sistema: "sistema", computador: "sistema",
  configuracoes: "configuracoes", configuracao: "configuracoes", "conversas anteriores": "configuracoes", "conversas antigas": "configuracoes",
  agenda: "agenda", "google agenda": "agenda", calendario: "agenda", nutricao: "nutricao", alimentacao: "nutricao", "meal planner": "nutricao",
  ...(SAUDE_NA_TELA && { saude: "saude", "sinais vitais": "saude", "dados de saude": "saude" }),
  agentes: "agentes", "mapa dos agentes": "agentes", "grafo dos agentes": "agentes", grafo: "agentes",
  avisos: "avisos", sino: "avisos", notificacoes: "avisos",
}));
const LIGAR = "(?:(?<liga>ligu?[ae]|ligar|ative|ativar?)|desligu?[ae]|desligar|desative|desativar?)", LUGAR = "(?:(?:[ao]s?|minhas?|meus?|d[aeo]s?|tela|painel|pagina|aba|menu) )*";
const frase = (...formas: string[]) => new RegExp(`^(?:${formas.join("|")})$`);
const ABRIR = frase(`(?:abr[aei]|abrir|vai (?:para|pra)|ir (?:para|pra)|(?:me )?mostr[ae] (?:a tela|o painel)) ${LUGAR}(?<nome>.+)`);
const FECHAR = frase(`(?:feche|fechar?)(?: ${LUGAR}(?<nome>.+))?`);
const CONVERSA = frase(`(?:(?<abre>abr[aei]|abrir|reabr[aei]|reabrir|(?:me )?mostr[ae]|mostrar)|recolh[ae]|recolher|escond[ae]|esconder|fech[ae]|fechar) (?:(?:[ao]|tela d[ao]) )?(?:conversa|chat|bate papo)`);
const CHAVE = frase(`${LIGAR} (?:[ao] )?(?:sua |seu )?(?<qual>voz|som|escuta|microfone|open ?project)`);
const CALADA = frase("(?:fica|fique) muda", "modo silencioso", "nao precisa falar", "nao fal[ae] mais"), SURDA = frase("(?:para|pare) de (?:me )?(?:ouvir|escutar)");
const PARAR = frase("para|pare|parar", "(?:para|pare) de falar", "silencio", "(?:fica |fique )?quieta", "cala a boca");
const REPETIR = frase("(?:pode )?(?:repete|repita|repetir)(?: isso| a resposta| o que voce disse)?", "(?:fal[ae]|le|leia) de novo", "nao (?:ouvi|escutei)");
const NOVA = frase("(?:(?:comeca|comece|comecar|abre|abra|abrir|inicia|iniciar|quero) )?(?:uma )?(?:nova conversa|conversa nova|outra conversa)", "(?:limpa|limpe|limpar) a (?:conversa|tela)");

export function comandoDaTela(texto: string): Comando | undefined {
  if (texto.length > 60) return undefined;
  const t = normalizar(texto), destino = DESTINOS.get(ABRIR.exec(t)?.groups?.nome ?? ""), fechar = FECHAR.exec(t), chave = CHAVE.exec(t)?.groups;
  if (destino) return { faz: "abrir", destino };
  // "Fecha o dia" é outra coisa: é ela quem ajuda a fechar.
  if (fechar && (!fechar.groups!.nome || DESTINOS.has(fechar.groups!.nome) || /^(?:tela|painel|janela|tudo|isso|isto)$/.test(fechar.groups!.nome))) return { faz: "fechar" };
  const conversa = CONVERSA.exec(t);
  if (conversa) return { faz: "conversa", abrir: !!conversa.groups!.abre };
  if (chave) return { faz: chave.qual.startsWith("open") ? "openproject" : /voz|som/.test(chave.qual) ? "voz" : "escuta", ligar: !!chave.liga };
  if (CALADA.test(t)) return { faz: "voz", ligar: false };
  if (SURDA.test(t)) return { faz: "escuta", ligar: false };
  return PARAR.test(t) ? { faz: "parar" } : REPETIR.test(t) ? { faz: "repetir" } : NOVA.test(t) ? { faz: "nova" } : undefined;
}

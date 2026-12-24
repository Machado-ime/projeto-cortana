// Regras da chamada pelo nome, sem microfone e sem tela.

export const LIMIAR = 0.3; // nota mínima do modelo; medida em voz/FASE_E.md
const FORTE = 0.5; // com dois blocos de 80 ms seguidos acima disto, a chamada é quase certa
const SILENCIO = 14; // 1,1 s quieto encerra a pergunta
const ESPERA = 75; // 6 s sem dizer nada desiste
const ESPERA_NA_SEQUENCIA = 100; // 8 s, para dar tempo de pensar na próxima pergunta
const MAXIMO = 750; // 1 minuto

/** Percebe a palavra pelas notas do detector. */
export class Atencao {
  private vez = 0;
  private desde = 0; // blocos desde a primeira nota acima do limiar
  zerar(): void { this.vez = 0; this.desde = 0; }
  /** Uma chamada fraca espera três blocos para ver se vira forte. */
  chamou(nota: number): "forte" | "fraca" | undefined {
    this.vez = nota >= FORTE ? this.vez + 1 : 0;
    if (this.vez >= 2) { this.zerar(); return "forte"; }
    if (this.desde || nota >= LIMIAR) this.desde++;
    if (this.desde > 3 && this.vez === 0) { this.zerar(); return "fraca"; }
    return undefined;
  }
}

/** Percebe quando a pergunta terminou. */
export class Turno {
  private blocos = 0;
  private falando = 0;
  private quieto = 0;
  private readonly sequencia: boolean;
  /** Na sequência de uma resposta, não há o fim do nome para ignorar. */
  constructor(sequencia = false) { this.sequencia = sequencia; }
  passo(fala: number): "segue" | "fim" | "nada" {
    // Os primeiros blocos ainda podem trazer o final de "Cortana".
    if (++this.blocos > (this.sequencia ? 0 : 2) && fala > 0.5) this.falando++;
    this.quieto = fala > 0.35 ? 0 : this.quieto + 1;
    const falou = this.falando >= 3;
    if (!falou && this.blocos >= (this.sequencia ? ESPERA_NA_SEQUENCIA : ESPERA)) return "nada";
    return (falou && this.quieto >= SILENCIO) || this.blocos >= MAXIMO ? "fim" : "segue";
  }
}

// Palavras de verdade, parecidas com o nome. No começo da frase, algumas são o próprio
// nome mal transcrito ("Cortando que horas são?"); depois de outra palavra, valem o que são.
const NOME_MAL_OUVIDO = new Set(["cortando", "cortada", "cortado", "cortina", "cortam", "cortante"]);
const CUMPRIMENTOS = new Set(["ei", "e", "oi", "ola", "o", "hey"]);
const OUTRAS = new Set("corta cortar cortam cortas cortou cortei cortava cortavam cortaram cortada cortadas cortado cortados cortando cortante cortina cortinas curta curtas contar contando contanto portanto santana montana fontana".split(" "));

const simples = (s: string) => s.normalize("NFD").replace(/[^\p{L}]/gu, "").toLowerCase();

/** Quantas letras é preciso trocar, tirar ou pôr para uma palavra virar a outra. */
function distancia(a: string, b: string): number {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    linha = nova;
  }
  return linha[b.length];
}

/**
 * Tira "Cortana" do começo do que foi transcrito e devolve só a pergunta.
 * Devolve undefined se o nome não está lá: foi uma ativação por engano.
 * Em uma chamada fraca, "cortina" é só cortina.
 */
export function tirarChamado(texto: string, forte = true): string | undefined {
  const palavras = texto.trim().split(/\s+/);
  for (let i = 0; i < Math.min(6, palavras.length); i++) {
    // Às vezes a transcrição separa: "Corta na". Vale o que ficar mais parecido.
    const [uma, duas] = [1, 2].map((n) => {
      // "Ei, Cortana" às vezes vem grudado: "Eikortana".
      const p = simples(palavras.slice(i, i + n).join("")).replace(/^ei(?=[ck]ort)/, "");
      const noComeco = i === 0 || (i === 1 && CUMPRIMENTOS.has(simples(palavras[0])));
      if (forte && noComeco && NOME_MAL_OUVIDO.has(p)) return 2;
      return OUTRAS.has(p) ? Infinity : distancia(p, "cortana");
    });
    const juntas = duas === 0 && uma > 0 ? 2 : uma <= 2 ? 1 : 0;
    if (!juntas) continue;
    const resto = palavras.slice(i + juntas).join(" ").replace(/^[\s,.!?…:;-]+/, "");
    return resto && resto[0].toUpperCase() + resto.slice(1);
  }
  return undefined;
}

/** "Obrigado", "só isso": encerra a conversa em vez de virar pergunta. */
export function encerraConversa(texto: string): boolean {
  const t = texto.normalize("NFD").replace(/[^\p{L} ]/gu, "").toLowerCase().trim().replace(/\s+cortana$/, "");
  return /^(ta |ok |nao |e |ah |muito )*(so isso|era isso|obrigad[oa]|valeu|tchau|nada|nao|mais nada|pode parar|deixa|deixa pra la|ate mais|beleza)( (obrigad[oa]|valeu|tchau|mesmo|nao))*$/.test(t);
}

/**
 * "O que você quer me dizer?": pede para ouvir os avisos. As frases curtas, como
 * "pode falar", só valem quando ela acabou de sinalizar que tem algo a dizer.
 */
export function pedeAvisos(texto: string, sinalizando: boolean): boolean {
  const t = texto.normalize("NFD").replace(/[^\p{L} ]/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
  if (/^(quais (sao )?|leia |le |me (fala|diga|diz) |tem (algum )?|fala )?(os |meus |os meus )?(novos? )?avisos?( novos?| pra mim| para mim)?$/.test(t)) return true;
  return sinalizando && (/^(o )?que (e que )?(voce |ce )?(quer|queria|tem) (a |para |pra |que )?(me )?(dizer|falar|contar)( pra mim| para mim)?$/.test(t)
    || /^(o que (foi|houve|aconteceu)|que foi|pode (falar|dizer|contar)|fala|fale|diga|diz|conta|conte|me (conta|fala|diga|diz))( cortana| ai| entao)?$/.test(t));
}

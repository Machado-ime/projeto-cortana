// Regras da chamada pelo nome, sem microfone e sem tela.

export const LIMIAR = 0.5; // nota mínima do modelo; medida em voz/FASE_D.md
const SEGUIDAS = 2; // blocos de 80 ms seguidos acima da nota
const SILENCIO = 14; // 1,1 s quieto encerra a pergunta
const ESPERA = 75; // 6 s sem dizer nada desiste
const MAXIMO = 750; // 1 minuto

/** Percebe a palavra pelas notas do detector. */
export class Atencao {
  private vez = 0;
  zerar(): void { this.vez = 0; }
  chamou(nota: number): boolean {
    this.vez = nota >= LIMIAR ? this.vez + 1 : 0;
    if (this.vez < SEGUIDAS) return false;
    this.vez = 0;
    return true;
  }
}

/** Percebe quando a pergunta terminou. */
export class Turno {
  private blocos = 0;
  private falando = 0;
  private quieto = 0;
  passo(fala: number): "segue" | "fim" | "nada" {
    // Os primeiros blocos ainda podem trazer o final de "Cortana".
    if (++this.blocos > 2 && fala > 0.5) this.falando++;
    this.quieto = fala > 0.35 ? 0 : this.quieto + 1;
    const falou = this.falando >= 3;
    if (!falou && this.blocos >= ESPERA) return "nada";
    return (falou && this.quieto >= SILENCIO) || this.blocos >= MAXIMO ? "fim" : "segue";
  }
}

// Palavras de verdade, parecidas com o nome, que o detector pode confundir.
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
 */
export function tirarChamado(texto: string): string | undefined {
  const palavras = texto.trim().split(/\s+/);
  for (let i = 0; i < Math.min(6, palavras.length); i++) {
    // Às vezes a transcrição separa: "Corta na". Vale o que ficar mais parecido.
    const [uma, duas] = [1, 2].map((n) => {
      const p = simples(palavras.slice(i, i + n).join(""));
      return OUTRAS.has(p) ? Infinity : distancia(p, "cortana");
    });
    const juntas = duas === 0 && uma > 0 ? 2 : uma <= 2 ? 1 : 0;
    if (!juntas) continue;
    const resto = palavras.slice(i + juntas).join(" ").replace(/^[\s,.!?…:;-]+/, "");
    return resto && resto[0].toUpperCase() + resto.slice(1);
  }
  return undefined;
}

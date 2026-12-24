// O que a voz leria letra por letra ou no gênero errado: unidades, horas, vezes e
// quantidades. "36 °C" vira "36 graus"; "2 tarefas", "duas tarefas".

const NUMERO = String.raw`\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?`;
const ANTES = String.raw`(?<![\p{L}\d.,:/])`; // não começa no meio de outro número, hora ou data
const FIM = String.raw`(?![\p{L}\d])`;

const DEZENAS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const CENTENAS = ["", "cento", "duzentas", "trezentas", "quatrocentas", "quinhentas", "seiscentas", "setecentas", "oitocentas", "novecentas"];

/** O número no feminino. Só escreve por extenso quando muda: 1, 2, 21, 32, 200... */
export function feminino(numero: string): string {
  const n = Number(numero.replaceAll(".", ""));
  if (!Number.isInteger(n) || n < 1 || n > 9_999) return numero;
  const d = n % 100, unidade = d > 10 && d < 20 ? 0 : n % 10, c = Math.floor((n % 1000) / 100), m = Math.floor(n / 1000);
  if (unidade !== 1 && unidade !== 2 && c < 2 && m !== 2) return numero;
  const resto = d > 20 && unidade ? `${DEZENAS[Math.floor(d / 10)]} e ${unidade === 1 ? "uma" : unidade === 2 ? "duas" : unidade}` : d === 1 ? "uma" : d === 2 ? "duas" : d ? String(d) : "";
  const centena = c === 1 && !d ? "cem" : CENTENAS[c];
  const milhar = m ? (m === 1 ? "mil" : `${m === 2 ? "duas" : m} mil`) : "";
  const abaixo = [centena, resto].filter(Boolean).join(" e ");
  return milhar && abaixo ? `${milhar}${!d || !c ? " e" : ""} ${abaixo}` : milhar || abaixo;
}

/** 21 vira "21 horas" no feminino; 1, "uma hora". */
export const horas = (h: number) => `${h ? feminino(String(h)) : "zero"} ${h < 2 ? "hora" : "horas"}`;

type Unidade = [um: string, varios: string, feminina?: true];
const UNIDADES: Record<string, Unidade> = {
  "°C": ["grau", "graus"], "ºC": ["grau", "graus"], "° C": ["grau", "graus"], "º C": ["grau", "graus"], "°": ["grau", "graus"],
  "km/h": ["quilômetro por hora", "quilômetros por hora"], "m/s": ["metro por segundo", "metros por segundo"],
  "m²": ["metro quadrado", "metros quadrados"], km: ["quilômetro", "quilômetros"], cm: ["centímetro", "centímetros"], mm: ["milímetro", "milímetros"], m: ["metro", "metros"],
  kg: ["quilo", "quilos"], mg: ["miligrama", "miligramas"], g: ["grama", "gramas"], ml: ["mililitro", "mililitros"], mL: ["mililitro", "mililitros"], l: ["litro", "litros"], L: ["litro", "litros"],
  kcal: ["caloria", "calorias", true], min: ["minuto", "minutos"], h: ["hora", "horas", true], s: ["segundo", "segundos"],
  TB: ["tera", "teras"], GB: ["giga", "gigas"], MB: ["mega", "megas"], KB: ["quilobyte", "quilobytes"], kB: ["quilobyte", "quilobytes"],
};
const QUAIS = Object.keys(UNIDADES).sort((a, b) => b.length - a.length).join("|");
const MEDIDA = new RegExp(`${ANTES}(${NUMERO})\\s?(${QUAIS})${FIM}`, "gu");
const FAIXA_DE_MEDIDA = new RegExp(`${ANTES}(${NUMERO})(?:\\s?(?:${QUAIS}))?\\s?[-–—]\\s?(?=(?:${NUMERO})\\s?(?:(?:${QUAIS})${FIM}|%|x${FIM}|(?:repetiç|minutos|horas|dias|semanas|pessoas|vezes|graus)))`, "gu");
const DURACAO = new RegExp(`${ANTES}(\\d+)\\s?h\\s?(?:e\\s)?([0-5]?\\d)\\s?min${FIM}`, "gu");

// Palavras femininas que aparecem no que ela conta: "2 tarefas", "1 colher", "3 novas mensagens".
const FEMININAS = "horas?|calorias?|vez(?:es)?|tarefas?|reuni(?:ão|ões)|aulas?|provas?|mensagens?|notícias?|contas?|coisas?|opç(?:ão|ões)|perguntas?|respostas?|semanas?|pessoas?|páginas?|refeiç(?:ão|ões)|receitas?|porç(?:ão|ões)|colher(?:es)?|xícaras?|fatias?|unidades?|bananas?|maçãs?|laranjas?|batatas?|conchas?|latas?|garrafas?|pitadas?|séries?|partes?|etapas?|entregas?|atividades?|consultas?|viagens?|ideias?|mudanças?|listas?|repetiç(?:ão|ões)|pendências?|abertas|feitas|atrasadas|concluídas|vencidas|outras|novas|delas";
const QUANTIDADE = new RegExp(`(?<![\\p{L}\\d.,:/]|dia )(${NUMERO})(?= (?:\\p{L}+as )?(?:${FEMININAS})${FIM})`, "gu");

const DE_COZINHA = "xícaras?|colher(?:es)?|copos?|unidades?|pacotes?|latas?|cebolas?|limão|limões|maçãs?|bananas?|abacates?|pão|litros?|quilos?|prato|porção|concha";
const FRACAO = new RegExp(`${ANTES}(?:(\\d+) (?:e )?)?(1\\/2|1\\/3|2\\/3|1\\/4|3\\/4|½|⅓|⅔|¼|¾) (?=(?:de )?(${DE_COZINHA})${FIM})`, "giu");
const PARTES: Record<string, string> = { "1/3": "um terço", "⅓": "um terço", "2/3": "dois terços", "⅔": "dois terços", "1/4": "um quarto", "¼": "um quarto", "3/4": "três quartos", "¾": "três quartos" };
const masculina = (palavra: string) => /^(copo|pacote|lim|abacate|pão|litro|quilo|prato)/i.test(palavra);

const USO = new RegExp(`${ANTES}(${NUMERO})\\/(?=(?:${NUMERO})\\s?(?:${QUAIS})${FIM})`, "gu"); // "6,2/9,9 GB"
const RITMO = /(?<!\d)(\d{1,2}):([0-5]\d)\s?min\/km/g;

/** Antes das datas e horas: "1/2 xícara" não é 1 de fevereiro. */
export function fracoes(texto: string): string {
  return texto.replace(USO, "$1 de ").replace(RITMO, (_, m: string, s: string) => `${Number(m)} minutos${s === "00" ? "" : ` e ${Number(s)} segundos`} por quilômetro`).replace(FRACAO, (tudo: string, inteiro: string | undefined, f: string, palavra: string, onde: number, todo: string) => {
    const comDe = todo.slice(onde + tudo.length).startsWith("de ");
    const parte = PARTES[f] ? `${PARTES[f]}${comDe ? "" : " de"}` : masculina(palavra) ? "meio" : "meia";
    return `${inteiro ? `${masculina(palavra) ? inteiro : feminino(inteiro)} e ` : ""}${parte} `;
  });
}

/** Depois das horas e datas: o que sobrou de unidades e quantidades. */
export function medidas(texto: string): string {
  return texto
    .replace(/(?<![\p{L}\d])mín\.?(?=:?\s)/giu, "mínima").replace(/(?<![\p{L}\d])máx\.?(?=:?\s)/giu, "máxima")
    .replace(/[~≈]\s?(?=\d)/g, "cerca de ")
    .replace(new RegExp(`(?<=(?:^|\\s)entre )${FAIXA_DE_MEDIDA.source}`, "giu"), "$1 e ").replace(FAIXA_DE_MEDIDA, "$1 a ")
    .replace(/(^|[\s(])[-−](?=\d+(?:,\d+)?\s?[°º])/g, "$1menos ")
    .replace(DURACAO, (_, h: string, m: string) => `${horas(Number(h))} e ${Number(m)} ${Number(m) === 1 ? "minuto" : "minutos"}`)
    .replace(/(?<![\p{L}\d.,:/])(\d+)\s?min\s?(\d+)\s?s(?![\p{L}\d])/gu, "$1 min e $2 s")
    .replace(new RegExp(`${ANTES}(\\d+),5\\s?h${FIM}`, "gu"), (_, h: string) => (h === "0" ? "meia hora" : `${horas(Number(h))} e meia`))
    .replace(MEDIDA, (_, n: string, u: string) => {
      const [um, varios, feminina] = UNIDADES[u];
      return `${feminina ? feminino(n) : n} ${Number(n.replaceAll(".", "").replace(",", ".")) < 2 ? um : varios}`;
    })
    .replace(/(calorias?|gramas?|quilos?|litros?|minutos?|horas?|mililitros?|megas?|gigas?|reais|centavos)\s?\/\s?(dia|semana|mês|hora|pessoa|porção|refeição|quilo|kg|litro|segundo|s)(?![\p{L}\d])/giu,
      (_, u: string, por: string) => `${u} por ${{ kg: "quilo", s: "segundo" }[por] ?? por}`)
    .replace(/(?<![\p{L}\d])(\d+)\s?[x×]\s?(?=\d)/gu, "$1 por ")
    .replace(/(?<![\p{L}\d.,])(\d+)\s?[x×](?![\p{L}\d])/gu, (_, n: string) => `${n} ${n === "1" ? "vez" : "vezes"}`)
    .replace(QUANTIDADE, (n) => feminino(n));
}

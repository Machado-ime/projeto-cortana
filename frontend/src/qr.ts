// O QR CODE DA AUTORIZAÇÃO: transforma um texto curto na grade de quadrados que
// a câmera lê. Sem biblioteca e sem rede. Só o necessário: bytes, correção de
// erro média (M) e versões 1 a 12, até 287 bytes, que dão para qualquer endereço do Tailscale com uma chave.

/** Por versão: bytes de correção em cada bloco e o tamanho em dados de cada bloco (ISO/IEC 18004, nível M). */
const BLOCOS: [correcao: number, dados: number[]][] = [
  [10, [16]], [16, [28]], [26, [44]], [18, [32, 32]], [24, [43, 43]], [16, [27, 27, 27, 27]],
  [18, [31, 31, 31, 31]], [22, [38, 38, 39, 39]], [22, [36, 36, 36, 37, 37]], [26, [43, 43, 43, 43, 44]], [30, [50, 51, 51, 51, 51]], [22, [36, 36, 36, 36, 36, 36, 37, 37]],
];
const ALINHAMENTO = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58]];
const MASCARAS: ((l: number, c: number) => boolean)[] = [
  (l, c) => (l + c) % 2 === 0, (l) => l % 2 === 0, (_, c) => c % 3 === 0, (l, c) => (l + c) % 3 === 0,
  (l, c) => (Math.floor(l / 2) + Math.floor(c / 3)) % 2 === 0, (l, c) => ((l * c) % 2) + ((l * c) % 3) === 0,
  (l, c) => (((l * c) % 2) + ((l * c) % 3)) % 2 === 0, (l, c) => (((l + c) % 2) + ((l * c) % 3)) % 2 === 0,
];

/** Multiplicação no corpo de 256 elementos usado pelo código de Reed-Solomon. */
function vezes(a: number, b: number): number {
  let r = 0;
  for (let i = 7; i >= 0; i--) r = (r << 1) ^ ((r >> 7) * 0x11d) ^ (((b >> i) & 1) * a);
  return r;
}

function corrigir(dados: number[], quantos: number): number[] {
  const divisor = [...Array<number>(quantos - 1).fill(0), 1];
  for (let i = 0, raiz = 1; i < quantos; i++, raiz = vezes(raiz, 2)) {
    for (let j = 0; j < quantos; j++) divisor[j] = vezes(divisor[j], raiz) ^ (divisor[j + 1] ?? 0);
  }
  const resto = Array<number>(quantos).fill(0);
  for (const d of dados) {
    const fator = d ^ resto.shift()!;
    resto.push(0);
    divisor.forEach((v, i) => { resto[i] ^= vezes(v, fator); });
  }
  return resto;
}

/** Os dados com a correção, na ordem em que entram na grade. */
function emBytes(texto: Uint8Array, versao: number): number[] {
  const [correcao, tamanhos] = BLOCOS[versao - 1];
  const total = tamanhos.reduce((a, b) => a + b);
  const bits = [0, 1, 0, 0];
  const por = (valor: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >> i) & 1); };
  por(texto.length, versao < 10 ? 8 : 16);
  for (const b of texto) por(b, 8);
  por(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const dados: number[] = [];
  for (let i = 0; i < bits.length; i += 8) dados.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let i = 0; dados.length < total; i++) dados.push(i % 2 ? 0x11 : 0xec);
  let inicio = 0;
  const blocos = tamanhos.map((t) => dados.slice(inicio, (inicio += t)));
  const intercalar = (partes: number[][]) => Array.from({ length: Math.max(...partes.map((p) => p.length)) }, (_, i) => partes.flatMap((p) => (i < p.length ? [p[i]] : []))).flat();
  return [...intercalar(blocos), ...intercalar(blocos.map((b) => corrigir(b, correcao)))];
}

/** Quanto a grade atrapalha a câmera: o menor valor escolhe a máscara. */
function pontos(g: boolean[][]): number {
  const n = g.length;
  let soma = 0, escuros = 0;
  for (const linhas of [g, g.map((_, c) => g.map((l) => l[c]))]) {
    for (const l of linhas) {
      const s = l.map(Number).join("");
      for (const igual of s.match(/0{5,}|1{5,}/g) ?? []) soma += igual.length - 2;
      for (let i = 0; i + 11 <= n; i++) if (["10111010000", "00001011101"].includes(s.slice(i, i + 11))) soma += 40;
    }
  }
  for (let l = 0; l < n; l++) for (let c = 0; c < n; c++) {
    if (g[l][c]) escuros++;
    if (l && c && g[l][c] === g[l - 1][c] && g[l][c] === g[l][c - 1] && g[l][c] === g[l - 1][c - 1]) soma += 3;
  }
  return soma + Math.floor(Math.abs(escuros * 20 - n * n * 10) / (n * n)) * 10;
}

/** A grade do QR code, em que true é escuro. A margem clara fica por conta de quem desenha. */
export function gerarQr(texto: string): boolean[][] {
  const bytes = new TextEncoder().encode(texto);
  const versao = BLOCOS.findIndex(([, d], i) => d.reduce((a, b) => a + b) >= bytes.length + (i < 9 ? 2 : 3)) + 1;
  if (!versao) throw new Error("Texto longo demais para o QR code.");
  const n = versao * 4 + 17;
  const g = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const fixo = g.map((l) => [...l]);
  const marcar = (l: number, c: number, escuro: boolean) => { if (l >= 0 && c >= 0 && l < n && c < n) { g[l][c] = escuro; fixo[l][c] = true; } };

  for (let i = 0; i < n; i++) { marcar(6, i, i % 2 === 0); marcar(i, 6, i % 2 === 0); }
  for (const [l, c] of [[3, 3], [3, n - 4], [n - 4, 3]]) {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); marcar(l + y, c + x, d !== 2 && d !== 4); }
  }
  const centros = ALINHAMENTO[versao - 1], fim = centros.at(-1);
  for (const l of centros) for (const c of centros) {
    if ((l === 6 && (c === 6 || c === fim)) || (l === fim && c === 6)) continue; // ali já há um canto
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) marcar(l + y, c + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }
  if (versao > 6) { // daqui em diante, a grade diz também a própria versão, em dois cantos
    let r = versao;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >> 11) * 0x1f25);
    const bits = (versao << 12) | r;
    for (let i = 0; i < 18; i++) { const escuro = !!((bits >> i) & 1), a = Math.floor(i / 3), b = n - 11 + (i % 3); marcar(a, b, escuro); marcar(b, a, escuro); }
  }
  const formato = (mascara: number) => { // o nível M vale 00, então só a máscara entra
    let r = mascara;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537);
    const bits = ((mascara << 10) | r) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const escuro = !!((bits >> i) & 1);
      if (i < 6) marcar(i, 8, escuro); else if (i < 8) marcar(i + 1, 8, escuro); else if (i === 8) marcar(8, 7, escuro); else marcar(8, 14 - i, escuro);
      if (i < 8) marcar(8, n - 1 - i, escuro); else marcar(n - 15 + i, 8, escuro);
    }
    marcar(n - 8, 8, true);
  };
  formato(0); // reserva o lugar antes de pôr os dados

  const bits = emBytes(bytes, versao).flatMap((b) => Array.from({ length: 8 }, (_, i) => !!((b >> (7 - i)) & 1)));
  let i = 0, subindo = true;
  for (let direita = n - 1; direita > 0; direita -= 2, subindo = !subindo) {
    if (direita === 6) direita = 5; // a coluna 6 é toda fixa
    for (let v = 0; v < n; v++) for (const c of [direita, direita - 1]) {
      const l = subindo ? n - 1 - v : v;
      if (!fixo[l][c]) g[l][c] = bits[i++] ?? false;
    }
  }

  const inverter = (m: number) => { for (let l = 0; l < n; l++) for (let c = 0; c < n; c++) if (!fixo[l][c] && MASCARAS[m](l, c)) g[l][c] = !g[l][c]; };
  let melhor = 0, menor = Infinity;
  for (let m = 0; m < 8; m++) {
    inverter(m); formato(m);
    const p = pontos(g);
    if (p < menor) { menor = p; melhor = m; }
    inverter(m); // inverter de novo desfaz
  }
  inverter(melhor); formato(melhor);
  return g;
}

// O código vai depois do "#", que o navegador nunca manda ao servidor.
export const enderecoComCodigo = (endereco: string, codigo: string) => `https://${endereco}/#codigo=${codigo}`;
/** Só 8 números valem; qualquer outra coisa é ignorada. */
export const codigoDoEndereco = (depoisDoJogoDaVelha: string) => /^#codigo=([0-9]{8})$/.exec(depoisDoJogoDaVelha)?.[1];

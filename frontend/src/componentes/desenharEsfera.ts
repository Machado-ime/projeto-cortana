// O desenho da esfera, quadro a quadro, só com contas de círculo.
// É o mesmo da Fase 1, agora com dois controles: energia (brilho) e ritmo.

const VOLTA = Math.PI * 2;
const OURO = 2.399963; // ângulo que espalha pontos por igual

const espalhar = (n: number) => Array.from({ length: n }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / n;
  const raio = Math.sqrt(1 - y * y);
  return { x: Math.cos(i * OURO) * raio, y, z: Math.sin(i * OURO) * raio };
});
const PONTOS = espalhar(460), POUCOS = espalhar(120); // na esfera do telefone, os 460 viram uma mancha
const POEIRA = Array.from({ length: 46 }, (_, i) => ({
  angulo: i * OURO,
  distancia: 1.12 + (((i * 37) % 46) / 46) * 0.62,
  ritmo: 0.05 + ((i * 17) % 11) / 110,
  tamanho: 0.6 + ((i * 13) % 7) / 6,
}));
const ORBITAS = [
  { achatar: 0.26, inclinar: -0.42, ritmo: 0.34, tamanho: 1.22 },
  { achatar: 0.34, inclinar: 0.62, ritmo: -0.26, tamanho: 1.31 },
  { achatar: 0.15, inclinar: 0.08, ritmo: 0.2, tamanho: 1.42 },
];
const ANEIS = [[0.74, 0.5, 0.22], [0.58, -0.75, 0.3], [0.43, 1.0, 0.38]] as const;

const cor = (r: number, g: number, b: number, a: number) => `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`;

export function desenharEsfera(c: CanvasRenderingContext2D, largura: number, altura: number, tempo: number, e: number, quente = 0): void {
  const base = Math.min(largura, altura, 680) * 0.295;
  c.clearRect(0, 0, largura, altura);
  if (base < 8) return;
  const R = base * (1 + Math.sin(tempo * 1.1) * 0.012 * (1 + e));
  const fino = Math.min(1, 0.3 + R / 85); // pequena, ela pede traços e pontos menores
  const disco = (raio: number) => { c.beginPath(); c.arc(0, 0, raio, 0, VOLTA); };

  c.save();
  c.translate(largura / 2, altura / 2);
  c.globalCompositeOperation = "lighter"; // as luzes se somam

  // halo
  let g = c.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.68);
  g.addColorStop(0, cor(40, 140, 255, 0.26 + e * 0.16));
  g.addColorStop(0.55, cor(24, 100, 230, 0.1 + e * 0.07));
  g.addColorStop(1, cor(10, 50, 160, 0));
  c.fillStyle = g; disco(R * 1.68); c.fill();

  // o sinal de que ela tem algo a dizer: um halo âmbar que respira devagar
  if (quente > 0.01) {
    const respira = quente * (0.6 + 0.4 * Math.sin(tempo * 2));
    g = c.createRadialGradient(0, 0, R * 0.7, 0, 0, R * 1.6);
    g.addColorStop(0, cor(255, 160, 60, 0));
    g.addColorStop(0.32, cor(255, 176, 84, 0.5 * respira));
    g.addColorStop(1, cor(255, 140, 40, 0));
    c.fillStyle = g; disco(R * 1.6); c.fill();
    c.strokeStyle = cor(255, 201, 138, 0.8 * respira);
    c.lineWidth = 2 * fino; disco(R * 1.03); c.stroke();
  }

  // ondas que se afastam do centro
  for (let i = 0; i < 3; i++) {
    const p = (tempo * (0.09 + e * 0.07) + i / 3) % 1;
    c.strokeStyle = cor(95, 215, 255, (1 - p) * p * (0.5 + e * 0.7));
    c.lineWidth = 1.2 * fino; disco(R * (1 + p * 0.66)); c.stroke();
  }

  // borda
  g = c.createRadialGradient(0, 0, R * 0.62, 0, 0, R);
  g.addColorStop(0, cor(30, 120, 255, 0));
  g.addColorStop(0.86, cor(50, 160, 255, 0.12 + e * 0.07));
  g.addColorStop(1, cor(140, 235, 255, 0.34 + e * 0.2));
  c.fillStyle = g; disco(R); c.fill();

  // superfície de pontos; 24 tons, porque montar uma cor para cada ponto custava metade do tempo deles
  const tons = Array.from({ length: 24 }, (_, i) => { const f = i / 23; return cor(90 + f * 110, 195 + f * 45, 255, 0.1 + f * (0.5 + e * 0.35)); });
  const cg = Math.cos(tempo * 0.22), sg = Math.sin(tempo * 0.22), ci = Math.cos(0.38), si = Math.sin(0.38);
  for (const p of R < 40 ? POUCOS : PONTOS) {
    const onda = 1 + Math.sin(p.y * 5 + tempo * 1.7) * (0.012 + e * 0.028);
    const x = (p.x * cg + p.z * sg) * onda, z1 = (p.z * cg - p.x * sg) * onda;
    const y = p.y * onda * ci - z1 * si, z = p.y * onda * si + z1 * ci;
    const frente = (z + 1.1) / 2.2, t = (0.5 + frente * 1.35) * fino;
    c.fillStyle = tons[Math.round(frente * 23)];
    c.fillRect(x * R * 0.95 - t / 2, y * R * 0.95 - t / 2, t, t);
  }

  // anéis internos
  ANEIS.forEach(([r, ritmo, a], i) => {
    c.strokeStyle = cor(110, 220, 255, a + e * 0.22);
    c.lineWidth = (i === 2 ? 1.8 : 1.1) * fino;
    const inicio = tempo * ritmo * 0.75;
    for (let k = 0; k < 3; k++) {
      const de = inicio + (k * VOLTA) / 3;
      c.beginPath(); c.arc(0, 0, R * r, de, de + 1.55 - i * 0.25); c.stroke();
    }
  });

  // órbitas
  for (const o of ORBITAS) {
    const a = R * o.tamanho, b = a * o.achatar, pos = tempo * o.ritmo * 1.5;
    c.save(); c.rotate(o.inclinar);
    c.strokeStyle = cor(80, 180, 255, 0.2 + e * 0.14); c.lineWidth = fino;
    c.beginPath(); c.ellipse(0, 0, a, b, 0, 0, VOLTA); c.stroke();
    c.strokeStyle = cor(150, 238, 255, 0.5 + e * 0.35); c.lineWidth = 1.6 * fino;
    c.beginPath(); c.ellipse(0, 0, a, b, 0, pos - 0.55, pos); c.stroke();
    c.fillStyle = cor(215, 250, 255, 0.95);
    c.beginPath(); c.arc(Math.cos(pos) * a, Math.sin(pos) * b, 2.3 * fino, 0, VOLTA); c.fill();
    c.restore();
  }

  for (const p of POEIRA) {
    const a = p.angulo + tempo * p.ritmo, d = R * (p.distancia + Math.sin(tempo * 0.5 + p.angulo) * 0.03);
    c.fillStyle = cor(130, 215, 255, 0.22 + 0.22 * Math.sin(tempo + p.angulo * 3) + e * 0.2);
    c.beginPath(); c.arc(Math.cos(a) * d, Math.sin(a) * d, p.tamanho * fino, 0, VOLTA); c.fill();
  }

  // núcleo
  const n = R * (0.34 + e * 0.07 + Math.sin(tempo * 1.8) * (0.012 + e * 0.02));
  g = c.createRadialGradient(0, 0, 0, 0, 0, n);
  g.addColorStop(0, cor(240, 253, 255, 0.95));
  g.addColorStop(0.28, cor(130, 230, 255, 0.72));
  g.addColorStop(0.65, cor(40, 140, 255, 0.28));
  g.addColorStop(1, cor(20, 90, 230, 0));
  c.fillStyle = g; disco(n); c.fill();
  c.restore();
}

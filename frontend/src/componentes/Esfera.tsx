import { useEffect, useRef } from "react";
import { desenharEsfera } from "./desenharEsfera";

/** energia: o brilho, de 0 a 1. ritmo: a velocidade, em que 1 é o normal. chamando: um halo quente, de quem tem algo a dizer. */
export function Esfera({ energia, ritmo, apagada, chamando }: { energia: number; ritmo: number; apagada: boolean; chamando: boolean }) {
  const tela = useRef<HTMLCanvasElement>(null);
  const alvo = useRef({ energia, ritmo, quente: Number(chamando) });
  const redesenhar = useRef(() => {});

  useEffect(() => { alvo.current = { energia, ritmo, quente: Number(chamando) }; redesenhar.current(); }, [energia, ritmo, chamando]);

  useEffect(() => {
    const canvas = tela.current!, c = canvas.getContext("2d")!;
    const menosMovimento = matchMedia("(prefers-reduced-motion: reduce)");
    let agora = { ...alvo.current }, tempo = 0, ultimo = 0, quadro = 0;

    const desenhar = () => desenharEsfera(c, canvas.clientWidth, canvas.clientHeight, tempo, agora.energia, agora.quente);
    const animar = (instante: number) => {
      quadro = requestAnimationFrame(animar);
      // Parada, 30 quadros por segundo bastam. Conversando, vão todos os que o monitor mostrar.
      if (alvo.current.energia < 0.6 && instante - ultimo < 30) return;
      const passo = Math.min((instante - ultimo) / 1000, 0.05), suave = Math.min(1, passo * 3.5);
      ultimo = instante;
      agora = {
        energia: agora.energia + (alvo.current.energia - agora.energia) * suave,
        ritmo: agora.ritmo + (alvo.current.ritmo - agora.ritmo) * suave,
        quente: agora.quente + (alvo.current.quente - agora.quente) * suave,
      };
      tempo += passo * agora.ritmo;
      desenhar();
    };
    // Quem pede menos movimento no sistema vê a esfera parada, só mudando o brilho.
    const ajustar = () => {
      cancelAnimationFrame(quadro);
      quadro = 0;
      if (menosMovimento.matches) { agora = { ...alvo.current }; desenhar(); }
      else { ultimo = performance.now(); quadro = requestAnimationFrame(animar); }
    };
    redesenhar.current = () => { if (menosMovimento.matches) ajustar(); };

    const medidor = new ResizeObserver(() => {
      const densidade = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(canvas.clientWidth * densidade);
      canvas.height = Math.round(canvas.clientHeight * densidade);
      c.setTransform(densidade, 0, 0, densidade, 0, 0);
      desenhar();
    });
    medidor.observe(canvas);
    menosMovimento.addEventListener("change", ajustar);
    ajustar();
    return () => {
      cancelAnimationFrame(quadro);
      medidor.disconnect();
      menosMovimento.removeEventListener("change", ajustar);
    };
  }, []);

  return <canvas ref={tela} className={apagada ? "esfera apagada" : "esfera"} aria-hidden="true" />;
}

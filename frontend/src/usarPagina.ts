// A página no navegador: o botão Voltar e a troca pela versão nova quando ela é publicada.

import { useEffect, useRef, useState } from "react";

/** Voltar, no telefone, fecha o que está aberto por cima da conversa em vez de sair da Cortana. */
export function usarVoltar(aberto: boolean, aoFechar: () => void) {
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    if (!aberto) return;
    history.pushState("aberto", "");
    const voltou = () => fechar.current();
    addEventListener("popstate", voltou);
    return () => { removeEventListener("popstate", voltou); if (history.state === "aberto") history.back(); }; // fechou por um botão
  }, [aberto]);
}

const TENTEI = "cortana-atualizada";
const PARADO = 60_000;
/** Os arquivos desta página, para comparar com os da publicada. Em desenvolvimento não há nenhum. */
const MINHA = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>("script[src], link[href]")]
  .map((e) => new URL("src" in e ? e.src : e.href).pathname).filter((c) => c.startsWith("/assets/")).sort().join();
let mexeu = 0;
for (const gesto of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(gesto, () => { mexeu = Date.now(); }, { passive: true });

/** Recarrega sozinha quando há uma versão nova, mas só sem ninguém mexendo e sem nada escrito em campo nenhum.
 *  Se não deu em 3 minutos, devolve true: a tela oferece um botão. */
export function usarVersao(publicada: string | undefined, ocupada: boolean): boolean {
  const nova = !!MINHA && !!publicada && publicada !== MINHA;
  const [demorou, setDemorou] = useState(false);
  useEffect(() => {
    if (!nova || ocupada || sessionStorage.getItem(TENTEI) === publicada) return; // já recarregou por esta versão: nunca fica em círculo
    const conferir = async () => {
      const escrito = [...document.querySelectorAll<HTMLInputElement>("input:not([type=checkbox]), textarea")].some((c) => c.value);
      if (escrito || Date.now() - mexeu < PARADO) return;
      if (!(await fetch("/").catch(() => undefined))?.ok) return; // sem rede agora, recarregar deixaria uma página de erro
      sessionStorage.setItem(TENTEI, publicada!);
      location.reload();
    };
    void conferir();
    const relogio = setInterval(conferir, 10_000);
    return () => clearInterval(relogio);
  }, [nova, ocupada, publicada]);
  useEffect(() => {
    if (!nova) return;
    const espera = setTimeout(() => setDemorou(true), 3 * 60_000);
    return () => clearTimeout(espera);
  }, [nova]);
  return nova && demorou;
}

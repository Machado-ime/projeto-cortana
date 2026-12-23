// Notificações do Windows quando a Cortana não está em primeiro plano. Quem
// permite é o usuário, no sino; a escolha fica neste navegador.

import { useEffect, useRef, useState } from "react";
import { DE_FORA } from "./configuracao";
import type { Conversa } from "./motor/conversa";
import { novidades } from "./motor/novidades";

const ESCOLHA = "cortana-notificacoes";
export type Notificacoes = { estado: "sem suporte" | "bloqueadas" | "ligadas" | "desligadas"; alternar: () => Promise<void> };

export function usarNotificacoes(conversa: Conversa): Notificacoes {
  // No telefone, o Android só aceita isto de outro jeito.
  const existe = !DE_FORA && "Notification" in window;
  const [permissao, setPermissao] = useState(existe ? Notification.permission : "denied");
  const [quer, setQuer] = useState(() => localStorage.getItem(ESCOLHA) === "sim");
  const antes = useRef(conversa);
  const ligadas = existe && permissao === "granted" && quer;

  useEffect(() => {
    const novas = novidades(antes.current, conversa);
    antes.current = conversa;
    if (!ligadas || document.hasFocus()) return;
    for (const n of novas) {
      // A mesma `tag` em duas abas vira uma notificação só.
      const aviso = new Notification(n.titulo, { body: n.texto, tag: n.id, icon: "/icone-192.png", lang: "pt-BR" });
      aviso.onclick = () => { window.focus(); aviso.close(); };
    }
  }, [conversa, ligadas]);

  return {
    estado: !existe ? "sem suporte" : permissao === "denied" ? "bloqueadas" : ligadas ? "ligadas" : "desligadas",
    alternar: async () => {
      const novo = !ligadas;
      if (novo && permissao !== "granted") {
        const resposta = await Notification.requestPermission();
        setPermissao(resposta);
        if (resposta !== "granted") return;
      }
      localStorage.setItem(ESCOLHA, novo ? "sim" : "não");
      setQuer(novo);
    },
  };
}

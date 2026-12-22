// Ajustes que não são segredo. Nunca coloque chave ou senha aqui: tudo o que
// está nesta pasta vai para o navegador.

/** Endereço do Gateway. Para usar outro, crie ".env.local" com VITE_GATEWAY_URL=... */
export const GATEWAY: string = import.meta.env.VITE_GATEWAY_URL || "ws://127.0.0.1:18789";

/** A conversa da Cortana no OpenClaw, a mesma da Fase 1. */
export const SESSAO = "agent:main:cortana";

/** Endereço da interface oficial do OpenClaw, para o que esta ainda não faz. */
export const CONTROL_UI = GATEWAY.replace(/^ws/, "http");

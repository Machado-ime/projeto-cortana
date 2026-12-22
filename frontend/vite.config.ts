import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

// Regra de segurança gravada na página pronta: ela só pode carregar arquivos
// daqui mesmo e só pode conversar com o Gateway. Qualquer outro destino é
// bloqueado pelo navegador.
function regraDeSeguranca(gateway: string): Plugin {
  const regra = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    `connect-src ${gateway}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "regra-de-seguranca",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: regra }, injectTo: "head-prepend" },
    ],
  };
}

export default defineConfig(({ mode }) => {
  const gateway = loadEnv(mode, ".").VITE_GATEWAY_URL || "ws://127.0.0.1:18789";
  // 127.0.0.1: só este computador acessa. A porta é fixa porque o navegador
  // guarda o pareamento por endereço; mudar a porta exigiria parear de novo.
  const endereco = { host: "127.0.0.1", port: 5173, strictPort: true };
  return { plugins: [react(), regraDeSeguranca(gateway)], server: endereco, preview: endereco };
});

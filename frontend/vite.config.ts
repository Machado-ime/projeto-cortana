import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// O dia a dia não passa por aqui: "npm start" monta a tela, e quem a serve é o
// motor (motor/servidor.ts), com as regras de segurança dele.
// "npm run dev" é só para mexer na tela. Usa outra porta e conversa com o motor
// que já está rodando; por isso, cuidado: são as suas conversas de verdade.
const MOTOR = "http://localhost:5190";
const motor = { target: MOTOR, changeOrigin: true, headers: { origin: MOTOR } };

export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port: 5174, strictPort: true, proxy: { "/motor": motor, "/voz": motor, "/nutricao": motor } },
});

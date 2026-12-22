import { useState } from "react";

const COMANDO = "openclaw gateway auth-token --show";

export function Pareamento({ motivo, aoParear }: { motivo?: string; aoParear: (chave: string) => void }) {
  const [chave, setChave] = useState("");
  const parear = () => {
    const limpa = chave.trim();
    if (!limpa) return;
    setChave(""); // sai do campo antes mesmo de conectar
    aoParear(limpa);
  };
  return (
    <section className="pareamento" aria-labelledby="titulo-pareamento">
      <h2 id="titulo-pareamento">Conectar este navegador</h2>
      <p>Só é preciso uma vez. Você prova que é o dono do OpenClaw, e ele cria uma credencial própria para esta tela, que só lê e envia mensagens.</p>
      {motivo && <p className="alerta" role="alert">{motivo}</p>}
      <ol>
        <li>No terminal do Ubuntu, rode: <code className="comando">{COMANDO}</code></li>
        <li>Copie a chave que aparecer e cole aqui. Não a envie para mais ninguém, nem em conversas.</li>
      </ol>
      <div className="barra">
        <input type="password" value={chave} autoComplete="off" spellCheck={false} aria-label="Chave do Gateway" placeholder="Chave do Gateway"
          onChange={(e) => setChave(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") parear(); }} />
        <button type="button" disabled={!chave.trim()} onClick={parear}>Conectar</button>
      </div>
      <p className="nota">A chave não é guardada. Ela é usada nesta conexão e descartada.</p>
    </section>
  );
}

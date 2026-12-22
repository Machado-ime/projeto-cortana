import { useState } from "react";
import { Conversa } from "./componentes/Conversa";
import { Esfera } from "./componentes/Esfera";
import { Atalhos, Detalhe, type NomeModulo } from "./componentes/Modulos";
import { Pareamento } from "./componentes/Pareamento";
import { usarCortana, type Cortana } from "./usarCortana";

type Situacao = { tom: "normal" | "ativo" | "apagado" | "alerta"; texto: string; energia: number; ritmo: number };

// As etapas que o Gateway informa antes de a resposta começar.
const ETAPAS: Record<string, string> = {
  starting_model: "Chamando o modelo",
  waiting_for_model: "Aguardando o modelo",
  memory_flushing: "Organizando a memória",
};

/** Tudo aqui vem de algo que de fato aconteceu; nada é suposto. */
function situacaoAtual({ conexao, conversa, ativa }: Cortana, editando: boolean): Situacao {
  const apagado = (texto: string): Situacao => ({ tom: "apagado", texto, energia: 0.1, ritmo: 0.35 });
  switch (conexao.tipo) {
    case "iniciando": return apagado("Iniciando");
    case "sem-pareamento": return apagado("Aguardando pareamento");
    case "conectando": return apagado("Conectando ao OpenClaw");
    case "reconectando": return apagado("Conexão perdida. Tentando de novo");
    case "aprovacao": return apagado("Aguardando sua aprovação");
    case "bloqueada": return { ...apagado("Sem conexão"), tom: "alerta" };
  }
  if (!conversa.carregada) return apagado("Carregando a conversa");
  if (ativa?.situacao === "respondendo") return { tom: "ativo", texto: "Respondendo", energia: 1, ritmo: 1.5 };
  if (ativa) return { tom: "ativo", texto: ETAPAS[ativa.etapa ?? ""] ?? "Processando", energia: 0.75, ritmo: 2.3 };
  if (conversa.pendentes.some((p) => !p.erro)) return { tom: "ativo", texto: "Enviando", energia: 0.75, ritmo: 1.6 };
  if (conversa.execucoes.at(-1)?.situacao === "erro") return { tom: "alerta", texto: "A última resposta falhou", energia: 0.3, ritmo: 0.7 };
  if (editando) return { tom: "normal", texto: "Mensagem em edição", energia: 0.55, ritmo: 1.1 };
  return { tom: "normal", texto: "Pronta", energia: 0.35, ritmo: 0.95 };
}

export function App() {
  const cortana = usarCortana();
  const [editando, setEditando] = useState(false);
  const [modulo, setModulo] = useState<NomeModulo>();
  const { conexao } = cortana;
  const s = situacaoAtual(cortana, editando);

  return (
    <div className={`app ${s.tom}`}>
      <header className="topo">
        <h1>CORTANA</h1>
        <span className="ligacao">{conexao.tipo === "conectada" ? "Conectada ao OpenClaw" : "Desconectada"}</span>
      </header>

      <Atalhos aberto={modulo} aoAbrir={setModulo} />

      <main className="centro">
        <Esfera energia={s.energia} ritmo={s.ritmo} apagada={s.tom === "apagado"} />
        <p className="situacao" role="status">{s.texto}</p>
        {modulo && <Detalhe key={modulo} modulo={modulo} cortana={cortana} aoFechar={() => setModulo(undefined)} />}
      </main>

      {conexao.tipo === "sem-pareamento" ? <Pareamento motivo={conexao.motivo} aoParear={cortana.parear} />
        : conexao.tipo === "aprovacao" ? (
          <section className="pareamento">
            <h2>Falta a sua aprovação</h2>
            <p>O OpenClaw recebeu o pedido deste navegador. Para aprovar, rode no terminal do Ubuntu:</p>
            <code className="comando">openclaw devices approve {conexao.pedido}</code>
            <div className="acoes"><button type="button" className="discreto" onClick={cortana.tentarDeNovo}>Já aprovei</button></div>
          </section>
        ) : conexao.tipo === "bloqueada" ? (
          <section className="pareamento">
            <h2>O OpenClaw recusou a conexão</h2>
            <p className="alerta" role="alert">{conexao.motivo}</p>
            <div className="acoes"><button type="button" className="discreto" onClick={cortana.tentarDeNovo}>Tentar de novo</button></div>
          </section>
        ) : <Conversa cortana={cortana} aoEditar={setEditando} />}
    </div>
  );
}

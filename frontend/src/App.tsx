import { useEffect, useState } from "react";
import { Conversa } from "./componentes/Conversa";
import { Entrada } from "./componentes/Entrada";
import { Esfera } from "./componentes/Esfera";
import { Atalhos, Detalhe, type NomeModulo } from "./componentes/Modulos";
import { Sino } from "./componentes/Sino";
import { nomeDaAtividade, ultimaFalhou, type Dia } from "./motor/conversa";
import { linhaDoDia } from "./motor/novidades";
import { usarCortana, type Cortana } from "./usarCortana";
import { usarNotificacoes } from "./usarNotificacoes";
import { usarEscuta, type EstadoEscuta } from "./voz/usarEscuta";
import { usarFala, type EstadoFala } from "./voz/usarFala";
import type { EstadoVoz } from "./voz/usarVoz";

type Situacao = { tom: "normal" | "ativo" | "apagado" | "alerta"; texto: string; energia: number; ritmo: number };

/** Tudo aqui vem de algo que de fato aconteceu; nada é suposto. */
function situacaoAtual({ conexao, conversa, ativa }: Cortana, editando: boolean, voz: EstadoVoz, fala: EstadoFala, escuta: EstadoEscuta): Situacao {
  const apagado = (texto: string): Situacao => ({ tom: "apagado", texto, energia: 0.1, ritmo: 0.35 });
  if (conexao === "conectando") return apagado("Conectando");
  if (conexao === "reconectando") return apagado("Conexão perdida. Tentando de novo");
  if (voz.tipo === "permissao") return { tom: "normal", texto: "Aguardando o microfone", energia: 0.45, ritmo: 1 };
  if (voz.tipo === "gravando" || escuta.tipo === "captando") return { tom: "ativo", texto: "Ouvindo você", energia: 0.85, ritmo: 1.2 };
  if (voz.tipo === "transcrevendo") return { tom: "ativo", texto: "Transcrevendo sua fala", energia: 0.7, ritmo: 1.9 };
  if (conversa.pedidos.length) return { tom: "alerta", texto: "Aguardando sua aprovação", energia: 0.55, ritmo: 0.9 };
  if (ativa?.texto && !ativa.atividade) return { tom: "ativo", texto: "Respondendo", energia: 1, ritmo: 1.5 };
  if (ativa) return { tom: "ativo", texto: nomeDaAtividade(ativa.atividade), energia: 0.75, ritmo: 2.3 };
  if (conversa.pendentes.some((p) => !p.erro)) return { tom: "ativo", texto: "Enviando", energia: 0.75, ritmo: 1.6 };
  if (fala.tipo === "preparando") return { tom: "ativo", texto: "Preparando a fala", energia: 0.75, ritmo: 1.4 };
  if (fala.tipo === "falando") return { tom: "ativo", texto: "Cortana falando", energia: 1, ritmo: 1.3 };
  if (ultimaFalhou(conversa.mensagens)) return { tom: "alerta", texto: "A última resposta não terminou", energia: 0.3, ritmo: 0.7 };
  if (editando) return { tom: "normal", texto: "Mensagem em edição", energia: 0.55, ritmo: 1.1 };
  if (escuta.tipo === "esperando") return { tom: "normal", texto: "Diga “Cortana”", energia: 0.4, ritmo: 1 };
  return { tom: "normal", texto: "Pronta", energia: 0.35, ritmo: 0.95 };
}

/** O próximo compromisso, sempre à vista. A conta de quanto falta anda sozinha. */
function LinhaDoDia({ dia }: { dia?: Dia }) {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const r = setInterval(() => setAgora(new Date()), 15_000); return () => clearInterval(r); }, []);
  const texto = linhaDoDia(dia, agora);
  return texto ? <p className="dia" title={texto}>{texto}</p> : null;
}

export function App() {
  const cortana = usarCortana();
  const [editando, setEditando] = useState(false);
  const [voz, setVoz] = useState<EstadoVoz>({ tipo: "inativo" });
  const [modulo, setModulo] = useState<NomeModulo>();
  const fala = usarFala();
  const escuta = usarEscuta();
  const notificacoes = usarNotificacoes(cortana.conversa);
  const { conexao } = cortana;
  const s = situacaoAtual(cortana, editando, voz, fala.estado, escuta.estado);

  if (conexao === "entrar") return <Entrada aoEntrar={cortana.entrar} />;
  return (
    <div className={`app ${s.tom}`}>
      <header className="topo">
        <h1>CORTANA</h1>
        <Sino cortana={cortana} notificacoes={notificacoes} />
        <button type="button" className="discreto chave" aria-pressed={escuta.ligada} title="Ouvir o microfone até você dizer “Cortana”"
          onClick={() => { if (!escuta.ligada) fala.preparar(); escuta.alternar(); }}>{escuta.ligada ? "Escuta ligada" : "Escuta desligada"}</button>
        <button type="button" className="discreto chave" aria-pressed={fala.ligada} onClick={fala.alternar}>{fala.ligada ? "Voz ligada" : "Voz desligada"}</button>
        <span className="ligacao">{conexao === "conectada" ? "Conectada" : "Desconectada"}</span>
      </header>

      <Atalhos aberto={modulo} aoAbrir={setModulo} />

      <main className="centro">
        <Esfera energia={s.energia} ritmo={s.ritmo} apagada={s.tom === "apagado"} />
        <div className="estado">
          <p className="situacao" role="status">{s.texto}</p>
          {conexao === "conectada" && <LinhaDoDia dia={cortana.conversa.dia} />}
        </div>
        {modulo && <Detalhe key={modulo} modulo={modulo} cortana={cortana} aoFechar={() => setModulo(undefined)} />}
      </main>

      <Conversa cortana={cortana} fala={fala} escuta={escuta} aoEditar={setEditando} aoMudarVoz={setVoz} />
    </div>
  );
}

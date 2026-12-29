import { useCallback, useEffect, useState } from "react";
import { Agentes } from "./componentes/Agentes";
import { Conversa } from "./componentes/Conversa";
import { Entrada } from "./componentes/Entrada";
import { Esfera } from "./componentes/Esfera";
import { Atalhos, Detalhe, type NomeModulo } from "./componentes/Modulos";
import { Nutricao } from "./componentes/Nutricao";
import { Recolher } from "./componentes/Recolher";
import { Saude } from "./componentes/Saude";
import { Sino } from "./componentes/Sino";
import { Tarefas } from "./componentes/Tarefas";
import { GOOGLE_AGENDA } from "./configuracao";
import type { Comando } from "./motor/comandos";
import { nomeDaAtividade, ultimaFalhou, type Dia } from "./motor/conversa";
import { linhaDoDia } from "./motor/novidades";
import { SAUDE_NA_TELA } from "./motor/saude";
import { usarCortana, type Cortana } from "./usarCortana";
import { usarNotificacoes } from "./usarNotificacoes";
import { usarVersao, usarVoltar } from "./usarPagina";
import { usarEscuta, type EstadoEscuta } from "./voz/usarEscuta";
import { usarFala, type EstadoFala } from "./voz/usarFala";
import type { EstadoVoz } from "./voz/usarVoz";

type Situacao = { tom: "normal" | "ativo" | "apagado" | "alerta"; texto: string; energia: number; ritmo: number };

/** Tudo aqui vem de algo que de fato aconteceu; nada é suposto. */
function situacaoAtual({ conexao, conversa, ativa }: Cortana, editando: boolean, voz: EstadoVoz, fala: EstadoFala, escuta: EstadoEscuta, sinalizando: boolean): Situacao {
  const apagado = (texto: string): Situacao => ({ tom: "apagado", texto, energia: 0.1, ritmo: 0.35 });
  if (conexao === "conectando") return apagado("Conectando");
  if (conexao === "reconectando") return apagado("Conexão perdida. Tentando de novo");
  if (voz.tipo === "permissao") return { tom: "normal", texto: "Aguardando o microfone", energia: 0.45, ritmo: 1 };
  if (voz.tipo === "gravando" || escuta.tipo === "captando") return { tom: "ativo", texto: escuta.tipo === "captando" && escuta.continua ? "Pode continuar" : "Ouvindo você", energia: 0.85, ritmo: 1.2 };
  if (voz.tipo === "transcrevendo") return { tom: "ativo", texto: "Transcrevendo sua fala", energia: 0.7, ritmo: 1.9 };
  if (conversa.pedidos.length) return { tom: "alerta", texto: "Aguardando sua aprovação", energia: 0.55, ritmo: 0.9 };
  if (ativa?.texto && !ativa.atividade) return { tom: "ativo", texto: "Respondendo", energia: 1, ritmo: 1.5 };
  if (ativa) return { tom: "ativo", texto: nomeDaAtividade(ativa.atividade), energia: 0.75, ritmo: 2.3 };
  if (conversa.pendentes.some((p) => !p.erro)) return { tom: "ativo", texto: "Enviando", energia: 0.75, ritmo: 1.6 };
  if (fala.tipo === "preparando") return { tom: "ativo", texto: "Preparando a fala", energia: 0.75, ritmo: 1.4 };
  if (fala.tipo === "falando") return { tom: "ativo", texto: "Cortana falando", energia: 1, ritmo: 1.3 };
  if (sinalizando) return { tom: "normal", texto: escuta.tipo === "esperando" ? "Tenho algo para te contar. Diga “Cortana, o que foi?”" : "Tenho algo para te contar", energia: 0.45, ritmo: 1 };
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

const PAINEL = "cortana-painel"; // o que ocupa o centro da tela continua aberto ao recarregar a página
const grande = (m?: string | null) => (m === "tarefas" || m === "nutricao" || (m === "saude" && SAUDE_NA_TELA) || m === "agentes" ? m : undefined);
const RECOLHIDA = "cortana-conversa-recolhida";
const VISTOS = "cortana-avisos-vistos";
function lerVistos(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(VISTOS) ?? "[]");
    return Array.isArray(v) ? v.map(String) : [];
  } catch { return []; }
}

export function App() {
  const cortana = usarCortana();
  const [editando, setEditando] = useState(false);
  const [voz, setVoz] = useState<EstadoVoz>({ tipo: "inativo" });
  const [ditando, setDitando] = useState(false); // o microfone está com a Nutrição
  const [modulo, setModulo] = useState<NomeModulo | undefined>(() => grande(localStorage.getItem(PAINEL)));
  const abrir = (m?: NomeModulo) => { setModulo(m); if (grande(m)) localStorage.setItem(PAINEL, m!); else localStorage.removeItem(PAINEL); };
  const [rascunho, setRascunho] = useState<{ texto: string }>(); // o que um botão deixa escrito na conversa
  const [recolhida, setRecolhida] = useState(() => localStorage.getItem(RECOLHIDA) === "sim");
  const recolher = useCallback((sim: boolean) => { setRecolhida(sim); if (sim) localStorage.setItem(RECOLHIDA, "sim"); else localStorage.removeItem(RECOLHIDA); }, []);
  const mostrarConversa = useCallback(() => recolher(false), [recolher]);
  const fala = usarFala();
  const { parar: calar } = fala;
  const ditar = useCallback((sim: boolean) => { if (sim) calar(); setDitando(sim); }, [calar]); // a voz dela entraria no ditado
  const escuta = usarEscuta();
  const notificacoes = usarNotificacoes(cortana.conversa);
  const { conexao } = cortana;

  // E-mail aparece só no sino. Ela não fala sem ser chamada: sinaliza, e você pergunta ou clica. O sinal some
  // depois de ouvir ou de abrir o sino; o aviso continua no sino até ser respondido.
  const { avisos } = cortana.conversa;
  const [sino, setSino] = useState(false);
  const [vistos, setVistos] = useState<string[]>(lerVistos);
  const sinalizando = avisos.some((a) => a.tipo !== "email" && !vistos.includes(a.id));
  const verAvisos = useCallback(() => setVistos((antes) => {
    const agora = avisos.map((a) => a.id);
    if (agora.length === antes.length && agora.every((id) => antes.includes(id))) return antes;
    localStorage.setItem(VISTOS, JSON.stringify(agora));
    return agora;
  }), [avisos]);
  useEffect(() => { if (sino) verAvisos(); }, [sino, verAvisos]);
  const contar = () => {
    if (!fala.ligada) return setSino(true);
    fala.preparar();
    fala.falar("avisos");
    verAvisos();
  };
  // Recolhida, a alça avisa que ela respondeu.
  const { carregada, pedidos } = cortana.conversa, resposta = cortana.conversa.mensagens.findLast((m) => m.de === "cortana")?.id ?? "";
  const [lida, setLida] = useState<string>();
  useEffect(() => { if (carregada && (!recolhida || lida === undefined)) setLida(resposta); }, [carregada, recolhida, lida, resposta]);
  const sinalDaConversa = !recolhida ? undefined : pedidos.length ? "Há um pedido esperando você" : resposta && lida !== undefined && resposta !== lida ? "Há uma resposta nova" : undefined;
  /** Um comando para a tela. Falso: agora não há o que fazer, e a frase vai para a conversa. Um texto: por que não deu. */
  const obedecer = (c: Comando): boolean | string => {
    if (c.faz === "fechar") { if (!sino && !modulo) return false; setSino(false); abrir(); }
    if (c.faz === "voz" && fala.ligada !== c.ligar) fala.alternar();
    if (c.faz === "escuta" && escuta.ligada !== c.ligar) { if (c.ligar) fala.preparar(); escuta.alternar(); }
    if (c.faz === "openproject") { abrir("projetos"); void cortana.openproject(c.ligar ? "ligar" : "desligar"); }
    if (c.faz === "conversa") recolher(!c.abrir);
    if (c.faz === "parar") { if (cortana.ativa) void cortana.parar(); else fala.parar(); }
    if (c.faz === "nova") void cortana.novaConversa();
    if (c.faz === "repetir") {
      const ultima = cortana.conversa.mensagens.findLast((m) => m.de === "cortana");
      if (!fala.ligada || !ultima) return false;
      fala.preparar();
      fala.falar(ultima.id);
    }
    if (c.faz !== "abrir") return true;
    if (c.destino === "agenda") {
      if (!navigator.userActivation.isActive) return "O navegador só abre outra página com um toque seu. Toque em Enviar.";
      window.open(GOOGLE_AGENDA, "_blank", "noopener,noreferrer");
    } else if (c.destino === "avisos") setSino(true);
    else abrir(c.destino);
    return true;
  };
  const s = situacaoAtual(cortana, editando, voz, fala.estado, escuta.estado, sinalizando);
  usarVoltar(sino || !!modulo, () => (sino ? setSino(false) : abrir()));
  const { conversa } = cortana;
  // Com a escuta ligada também não: depois de recarregar, o navegador só libera o som com um clique.
  // Nem com a Nutrição aberta: o que está escrito dentro dela não aparece daqui.
  const desatualizada = usarVersao(conversa.versao, modulo === "nutricao" || editando || !!conversa.execucao || conversa.pendentes.length + conversa.pedidos.length > 0
    || escuta.ligada || !["inativo", "erro"].includes(voz.tipo) || ["preparando", "falando"].includes(fala.estado.tipo));

  if (conexao === "entrar") return <Entrada aoEntrar={cortana.entrar} />;
  const esfera = <Esfera energia={s.energia} ritmo={s.ritmo} apagada={s.tom === "apagado"} chamando={sinalizando} />;
  const situacao = <p className="situacao" role="status">{s.texto}</p>;
  const ouvir = sinalizando && s.tom === "normal" && <button type="button" className="discreto contar" onClick={contar}>{fala.ligada ? "Ouvir" : "Ver"}</button>;
  return (
    <div className={`app ${s.tom}${recolhida ? " recolhida" : ""}`}>
      <header className="topo">
        <h1>CORTANA</h1>
        <Sino cortana={cortana} notificacoes={notificacoes} aberto={sino} setAberto={setSino} />
        <button type="button" className="discreto chave" aria-pressed={escuta.ligada} title="Ouvir o microfone até você dizer “Cortana”"
          onClick={() => { if (!escuta.ligada) fala.preparar(); escuta.alternar(); }}>{escuta.ligada ? "Escuta ligada" : "Escuta desligada"}</button>
        <button type="button" className="discreto chave" aria-pressed={fala.ligada} onClick={fala.alternar}>{fala.ligada ? "Voz ligada" : "Voz desligada"}</button>
        <span className="ligacao">{conexao === "conectada" ? "Conectada" : "Desconectada"}</span>
      </header>

      <Atalhos aberto={modulo} aoAbrir={abrir} />

      <main className="centro">
        {modulo === "tarefas" ? (
          // A esfera vai para dentro do mostrador do dia: só uma fica viva por vez.
          <Tarefas cortana={cortana} esfera={esfera} estado={<>{situacao}{ouvir}</>} aoFechar={() => abrir()}
            aoEscrever={(texto) => { setRascunho({ texto }); recolher(false); if (matchMedia("(max-width: 1020px)").matches) abrir(); }} />
        ) : modulo === "nutricao" ? (
          <Nutricao cortana={cortana} esfera={esfera} estado={<>{situacao}{ouvir}</>} aoFechar={() => abrir()} aoDitar={ditar} />
        ) : modulo === "saude" && SAUDE_NA_TELA ? (
          <Saude cortana={cortana} esfera={esfera} estado={<>{situacao}{ouvir}</>} aoFechar={() => abrir()} />
        ) : modulo === "agentes" ? (
          <Agentes cortana={cortana} esfera={esfera} estado={<>{situacao}{ouvir}</>} aoFechar={() => abrir()} />
        ) : (
          <>
            <div className="palco">
              {esfera}
              {modulo && <Detalhe key={modulo} modulo={modulo} cortana={cortana} aoFechar={() => abrir()} />}
            </div>
            <div className="estado">{situacao}{conexao === "conectada" && <LinhaDoDia dia={cortana.conversa.dia} />}</div>
            {ouvir}
          </>
        )}
      </main>

      <Recolher recolhida={recolhida} sinal={sinalDaConversa} aoMudar={recolher} />
      <Conversa cortana={cortana} recolhida={recolhida} aoPrecisar={mostrarConversa} desatualizada={desatualizada} fala={fala} escuta={escuta} ditando={ditando} aoEditar={setEditando} aoMudarVoz={setVoz} sinalizando={sinalizando} contar={contar} rascunho={rascunho} obedecer={obedecer} />
    </div>
  );
}

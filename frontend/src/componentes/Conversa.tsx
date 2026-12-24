import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { prepararAnexo } from "../motor/anexo";
import { comandoBarrado, nomeDaAtividade, paraRepetir, type Extras } from "../motor/conversa";
import type { Cortana } from "../usarCortana";
import type { Escuta } from "../voz/usarEscuta";
import type { Fala } from "../voz/usarFala";
import { pedeAvisos } from "../voz/chamado";
import { usarVoz, type EstadoVoz } from "../voz/usarVoz";
import { Aprovacao } from "./Aprovacao";
import { Clipe, NomeDoAnexo, PainelAnexo } from "./Anexo";
import { CartaoCompromisso } from "./CartaoCompromisso";
import { Microfone, PainelEscuta, PainelFala, PainelVoz } from "./Voz";
import { Texto } from "./Texto";

const hora = (ms?: number) => ms ? new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

type Props = { cortana: Cortana; fala: Fala; escuta: Escuta; aoEditar: (editando: boolean) => void; aoMudarVoz: (estado: EstadoVoz) => void; sinalizando: boolean; contar: () => void; rascunho?: { texto: string } };

export function Conversa({ cortana, fala, escuta, aoEditar, aoMudarVoz, sinalizando, contar, rascunho }: Props) {
  const { conversa, conexao, ativa, falha } = cortana;
  const [texto, setTexto] = useState("");
  const [aviso, setAviso] = useState<string>();
  const [anexo, setAnexo] = useState<Extras["anexo"]>();
  const lista = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const noFim = useRef(true);
  const tamanho = useRef("");
  const conectada = conexao === "conectada";
  const podeEnviar = conectada && conversa.carregada && !ativa && texto.trim() !== "";

  // Um botão de outro lugar da tela começou a frase: ele termina aqui.
  useEffect(() => {
    if (!rascunho) return;
    setTexto((t) => (t.trim() ? `${t.trim()} ${rascunho.texto}` : rascunho.texto));
    campo.current?.focus();
  }, [rascunho]);

  const editando = texto.trim() !== "";
  useEffect(() => aoEditar(editando), [editando, aoEditar]);

  // Acompanha a resposta, a menos que você tenha rolado para ler algo acima. A que chega
  // inteira e não cabe na tela é mostrada do começo.
  useLayoutEffect(() => {
    const l = lista.current;
    if (!noFim.current || !l) return;
    l.scrollTop = l.scrollHeight;
    if (ativa || !conversa.mensagens.at(-1)?.direto) return;
    const acima = l.getBoundingClientRect().top + 12 - [...l.querySelectorAll("article")].at(-1)!.getBoundingClientRect().top;
    if (acima > 0) { l.scrollTop -= acima; noFim.current = false; }
  }, [conversa, ativa]);

  // Se a janela muda de tamanho, quem estava no fim continua no fim.
  useEffect(() => {
    const l = lista.current!;
    const medidor = new ResizeObserver(() => {
      tamanho.current = `${l.clientWidth}x${l.clientHeight}`;
      if (noFim.current) l.scrollTop = l.scrollHeight;
    });
    medidor.observe(l);
    return () => medidor.disconnect();
  }, []);

  // O campo cresce com o texto, até um limite.
  useLayoutEffect(() => {
    const c = campo.current!;
    c.rows = 1;
    c.rows = Math.min(6, Math.max(1, Math.floor(c.scrollHeight / 24)));
  }, [texto]);

  // Só fala a resposta do que foi enviado desta tela, quando ela termina. Assim,
  // duas abas não falam juntas e o resumo da manhã não assusta ninguém.
  const pergunta = useRef<string>(undefined);
  const mandar = (mensagem: string, chave: string = crypto.randomUUID(), extras?: Extras) => {
    pergunta.current = chave;
    fala.preparar();
    void cortana.enviar(mensagem, chave, extras);
  };
  /** A última resposta falhou: o motor troca a tentativa que deu errado por outra. */
  const repetir = (id: string) => {
    noFim.current = true;
    pergunta.current = id;
    fala.preparar();
    void cortana.repetir(id);
  };
  /** Uma mensagem nova leva o arquivo escolhido, se houver. */
  const mandarNova = (mensagem: string) => {
    noFim.current = true;
    mandar(mensagem, undefined, anexo && { anexo });
    setAnexo(undefined);
  };
  const escolher = (arquivo: File) => {
    setAviso(undefined);
    prepararAnexo(arquivo).then((a) => { setAnexo(a); campo.current?.focus(); }, (e: Error) => setAviso(e.message));
  };
  const { falar, calar } = fala;
  // Abriu outra conversa: ela não continua falando o que saiu da tela.
  const falada = "id" in fala.estado ? fala.estado.id : undefined;
  useEffect(() => {
    if (falada && falada !== "avisos" && conversa.carregada && !conversa.mensagens.some((m) => m.id === falada)) calar();
  }, [falada, conversa, calar]);
  useEffect(() => {
    if (!pergunta.current || ativa) return;
    const depois = conversa.mensagens.slice(conversa.mensagens.findIndex((m) => m.id === pergunta.current) + 1);
    if (depois.length === conversa.mensagens.length || !depois.length) return; // ainda não chegou
    pergunta.current = undefined;
    const ultima = depois.at(-1)!;
    if (ultima.de === "cortana") falar(ultima.id);
  }, [conversa, ativa, falar]);

  const enviar = () => {
    if (!podeEnviar) return;
    if (comandoBarrado(texto)) {
      setAviso("Esse comando não existe. Funcionam: /google_calendar, /tarefas, /noticias, /pesquisa_com_fontes e /resumo_da_manha.");
      return;
    }
    seguida.current = false;
    escuta.cancelar();
    mandarNova(texto.trim());
    setTexto("");
  };

  // O que foi falado segue o caminho do que é digitado. Se não puder ser enviado
  // agora, vai para o campo de texto em vez de se perder.
  const seguida = useRef(false); // a última pergunta foi falada: depois da resposta, ela ouve mais uma
  const [guardada, setGuardada] = useState<string>(); // falada enquanto ela respondia outra coisa: vai em seguida
  const voz = usarVoz((falado) => {
    if (conversa.avisos.length && pedeAvisos(falado, sinalizando)) {
      seguida.current = true;
      return contar();
    }
    const barrado = comandoBarrado(falado);
    if (conectada && conversa.carregada && ativa && !barrado) return setGuardada((g) => (g ? `${g} ${falado}` : falado));
    if (!conectada || !conversa.carregada || barrado) {
      setTexto((t) => (t.trim() ? `${t.trim()} ${falado}` : falado));
      setAviso("Não enviei o que você falou. O texto está no campo abaixo.");
      return;
    }
    setAviso(undefined);
    seguida.current = true;
    mandarNova(falado);
  });
  useEffect(() => {
    if (!guardada || !conectada || !conversa.carregada || ativa) return;
    setGuardada(undefined);
    seguida.current = true;
    mandarNova(guardada);
  });
  useEffect(() => aoMudarVoz(voz.estado), [voz.estado, aoMudarVoz]);
  const { preparar } = cortana;
  const comecou = editando || voz.estado.tipo === "gravando" || escuta.estado.tipo === "captando";
  useEffect(() => { if (comecou && conectada) preparar(); }, [comecou, conectada, preparar]);

  // A escuta para enquanto ela pensa, fala ou o microfone tem outro uso. Assim,
  // a voz da própria Cortana não a chama.
  const { pausar, entregarPara, seguir } = escuta;
  const emUso = !["inativo", "erro", "duvida"].includes(voz.estado.tipo) || ["preparando", "falando"].includes(fala.estado.tipo);
  const livre = conectada && conversa.carregada && !ativa && !conversa.pendentes.some((p) => !p.erro) && !emUso;
  // Enquanto ela fala, só o nome é ouvido, para interromper. Se o texto dela traz o
  // próprio nome, nem isso: a voz sintetizada se chamaria.
  const falando = fala.estado.tipo === "falando" ? fala.estado.id : undefined;
  const textoFalado = falando === "avisos" ? conversa.avisos.map((a) => a.texto).join(" ") : conversa.mensagens.find((m) => m.id === falando)?.texto;
  const interrompivel = falando !== undefined && conectada && !ativa && ["inativo", "erro", "duvida"].includes(voz.estado.tipo) && !!textoFalado && !/cortana/i.test(textoFalado);
  const pausa = livre ? false : interrompivel ? "nome" : true;
  useEffect(() => pausar(pausa), [pausa, pausar]);
  useEffect(() => entregarPara(voz.receber, fala.parar), [voz.receber, fala.parar, entregarPara]);

  // Terminou de responder a uma pergunta falada: ouve a próxima sem exigir o nome.
  // A espera curta deixa o fim da voz dela sair das caixas de som.
  useEffect(() => {
    if (!livre || !seguida.current || pergunta.current) return;
    const espera = setTimeout(() => { seguida.current = false; seguir(); }, 400);
    return () => clearTimeout(espera);
  }, [livre, conversa, fala.estado, seguir]);

  // Só a última resposta oferece o botão: nas antigas, a pergunta já passou.
  const ultima = conversa.mensagens.findLast((m) => m.de !== "aviso");
  const vazia = conversa.carregada && !conversa.mensagens.length && !conversa.pendentes.length && !ativa;
  const falhou = ativa || conversa.pendentes.length ? undefined : paraRepetir(conversa.mensagens);

  return (
    <section className="conversa" aria-label="Conversa com a Cortana">
      <div className="mensagens" ref={lista} role="log" aria-live="polite" tabIndex={0}
        onScroll={(e) => {
          const l = e.currentTarget;
          // Rolagem causada pela mudança de tamanho não é uma escolha sua.
          if (tamanho.current === `${l.clientWidth}x${l.clientHeight}`) noFim.current = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
        }}>
        {!conversa.carregada && <p className="vazio">{conectada ? "Carregando a conversa" : "A conversa aparece aqui quando houver conexão."}</p>}
        {vazia && <p className="vazio">Nenhuma mensagem ainda. Escreva abaixo para começar.</p>}

        {conversa.mensagens.map((m) => (
          <article key={m.id} className={`mensagem ${m.de}`}>
            <header>{m.de === "voce" ? "Você" : m.de === "cortana" ? "Cortana" : "Aviso"}{m.direto && <span className="direto">Direto dos seus dados</span>}<time>{hora(m.hora)}</time></header>
            {m.anexo && <NomeDoAnexo nome={m.anexo.nome} />}
            {m.compromisso ? <CartaoCompromisso compromisso={m.compromisso} /> : <Texto>{m.texto}</Texto>}
            {m.direto && m === ultima && !ativa && !conversa.pendentes.length && (
              <button type="button" className="discreto" disabled={!conectada} onClick={() => { noFim.current = true; mandar(m.direto!, undefined, { direto: false }); }}>Perguntar à Cortana</button>
            )}
          </article>
        ))}

        {falhou && <button type="button" className="discreto repetir" disabled={!conectada} onClick={() => repetir(falhou)}>Tentar de novo</button>}

        {conversa.pendentes.map((p) => (
          <article key={p.chave} className="mensagem voce">
            <header>Você<time>{p.erro ? "não enviada" : hora(p.hora)}</time></header>
            {p.extras?.anexo && <NomeDoAnexo nome={p.extras.anexo.nome} />}
            <Texto>{p.texto}</Texto>
            {p.erro && (
              <div className="alerta" role="alert">
                {p.erro}
                <div className="acoes">
                  <button type="button" className="discreto" disabled={!conectada} onClick={() => mandar(p.texto, p.chave, p.extras)}>Tentar de novo</button>
                  <button type="button" className="discreto" onClick={() => cortana.descartar(p.chave)}>Descartar</button>
                </div>
              </div>
            )}
          </article>
        ))}

        {ativa && (
          <article key={ativa.id} className="mensagem cortana">
            <header>Cortana</header>
            {ativa.texto && <Texto>{ativa.texto}</Texto>}
            {(!ativa.texto || ativa.atividade) && <p className="pensando">{conversa.pedidos.length ? "Aguardando sua aprovação" : nomeDaAtividade(ativa.atividade)}</p>}
          </article>
        )}
      </div>

      {conversa.pedidos.map((p) => <Aprovacao key={p.id} pedido={p} ligada={conectada} aoDecidir={(...d) => cortana.decidir(p.id, ...d)} />)}

      {(falha || aviso) && <p className="alerta" role="alert">{falha ?? aviso}</p>}
      {anexo && <PainelAnexo nome={anexo.nome} aoTirar={() => setAnexo(undefined)} />}
      {guardada && <div className="voz"><p>Vou perguntar em seguida: “{guardada}”</p><button type="button" className="discreto" onClick={() => setGuardada(undefined)}>Descartar</button></div>}
      <PainelEscuta escuta={escuta} />
      <PainelVoz voz={voz} />
      <PainelFala fala={fala} />
      <div className="barra">
        <Clipe aoEscolher={escolher} desligado={!conectada} />
        <textarea ref={campo} rows={1} value={texto} maxLength={20_000} disabled={!conectada}
          aria-label="Mensagem para a Cortana" placeholder={conectada ? (anexo ? "Pergunte sobre ele" : "Escreva para a Cortana") : "Sem conexão"}
          onChange={(e) => { setTexto(e.target.value); setAviso(undefined); }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!e.repeat) enviar(); }
          }} />
        <Microfone voz={voz} aoIniciar={() => { escuta.cancelar(); fala.preparar(); }} podeIniciar={conectada && conversa.carregada && !ativa} />
        {ativa
          ? <button type="button" className="parar" disabled={!conectada} onClick={() => void cortana.parar()}>Parar</button>
          : <button type="button" disabled={!podeEnviar} onClick={enviar}>Enviar</button>}
      </div>
    </section>
  );
}

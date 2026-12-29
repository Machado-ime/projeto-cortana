import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { prepararAnexo } from "../motor/anexo";
import { comandoDaTela, type Comando } from "../motor/comandos";
import { comandoBarrado, sobreOPedido, sugestoes, type Extras, type Pendente } from "../motor/conversa";
import { RASCUNHO, type Cortana } from "../usarCortana";
import type { Escuta } from "../voz/usarEscuta";
import type { Fala } from "../voz/usarFala";
import { pedeAvisos } from "../voz/chamado";
import { usarVoz, type EstadoVoz } from "../voz/usarVoz";
import { Aprovacao } from "./Aprovacao";
import { Clipe, PainelAnexo, usarArquivoSolto } from "./Anexo";
import { Historico } from "./Historico";
import { Microfone, PainelEscuta, PainelFala, PainelVoz } from "./Voz";

const PARADA = 3_600_000; // sem conversa há mais que isto, ela sugere por onde começar
const SO_O_ARQUIVO = "Olhe este arquivo e me diga o que importa nele.";
const comMouse = matchMedia("(pointer: fine)").matches; // no telefone, focar o campo abre o teclado

type Props = { cortana: Cortana; recolhida: boolean; aoPrecisar: () => void; desatualizada: boolean; fala: Fala; escuta: Escuta; ditando: boolean; aoEditar: (editando: boolean) => void; aoMudarVoz: (estado: EstadoVoz) => void; sinalizando: boolean; contar: () => void; rascunho?: { texto: string }; obedecer: (c: Comando) => boolean | string };

export function Conversa({ cortana, recolhida, aoPrecisar, desatualizada, fala, escuta, ditando, aoEditar, aoMudarVoz, sinalizando, contar, rascunho, obedecer }: Props) {
  const { conversa, conexao, ativa, falha } = cortana;
  const [texto, setTexto] = useState(() => localStorage.getItem(RASCUNHO) ?? "");
  const [aviso, setAviso] = useState<string>();
  const [anexo, setAnexo] = useState<Extras["anexo"]>();
  const campo = useRef<HTMLTextAreaElement>(null);
  const noFim = useRef(true);
  const conectada = conexao === "conectada";
  const editando = texto.trim() !== "", podeEnviar = editando || !!anexo;

  /** Junta ao que já está escrito, sem apagar nada. */
  const escrever = useCallback((novo: string) => {
    setTexto((t) => (t.trim() ? `${t.trim()} ${novo}` : novo));
    campo.current?.focus();
  }, []);
  // Um botão de outro lugar da tela começou a frase: ele termina aqui.
  useEffect(() => { if (rascunho) escrever(rascunho.texto); }, [rascunho, escrever]);
  useEffect(() => aoEditar(podeEnviar), [podeEnviar, aoEditar]);

  // O que ainda não foi enviado volta para o campo se a página recarregar.
  useEffect(() => {
    const guardar = [...conversa.pendentes.filter((p) => p.espera || p.erro).map((p) => p.texto), texto].filter((t) => t.trim()).join("\n");
    if (guardar) localStorage.setItem(RASCUNHO, guardar); else localStorage.removeItem(RASCUNHO);
  }, [texto, conversa.pendentes]);

  // O campo cresce com o texto, até um limite.
  useLayoutEffect(() => {
    const c = campo.current!;
    c.rows = 1;
    c.rows = Math.min(6, Math.max(1, Math.floor(c.scrollHeight / 24)));
  }, [texto, recolhida]); // recolhida, não há o que medir

  // Só fala a resposta do que foi enviado desta tela, quando ela termina. Assim,
  // duas abas não falam juntas e o resumo da manhã não assusta ninguém.
  const pergunta = useRef<string>(undefined);
  const mandar = (mensagem: string, chave: string = crypto.randomUUID(), extras?: Extras) => {
    noFim.current = true;
    pergunta.current = chave;
    fala.preparar();
    cortana.enviar(mensagem, chave, extras);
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
    mandar(mensagem, undefined, anexo && { anexo });
    setAnexo(undefined);
  };
  const escolher = useCallback((arquivo: File) => {
    setAviso(undefined);
    prepararAnexo(arquivo).then((a) => { setAnexo(a); if (comMouse) campo.current?.focus(); }, (e: Error) => setAviso(e.message));
  }, []);
  const soltando = usarArquivoSolto(escolher);

  const { falar, calar, preparar: prepararFala } = fala;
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
  const ouvir = useCallback((id: string) => { prepararFala(); falar(id); }, [prepararFala, falar]);

  /** Escrito ou falado: é um comando para a tela, responde ao pedido aberto ou vira uma mensagem. Devolve por que não foi, se não foi. */
  const entregar = (mensagem: string): string | undefined => {
    const comando = anexo ? undefined : comandoDaTela(mensagem), feito = comando && obedecer(comando);
    if (feito) return feito === true ? undefined : feito;
    if (comandoBarrado(mensagem)) return "Esse comando não existe. Funcionam: /google_calendar, /tarefas, /noticias, /pesquisa_com_fontes e /resumo_da_manha.";
    const [pedido, outro] = conversa.pedidos;
    if (!pedido || anexo) return void mandarNova(mensagem);
    if (outro) return "Há mais de um pedido aberto. Responda a cada um pelos botões acima.";
    // Aprovar continua sendo só pelo botão, com o que vai mudar à vista.
    const sentido = sobreOPedido(mensagem);
    if (sentido === "sim") return "Para aprovar, toque em Aprovar no pedido acima.";
    void cortana.decidir(pedido.id, false, sentido === "nao" ? undefined : mensagem.slice(0, 500));
  };
  const enviar = () => {
    if (!podeEnviar) return;
    const recusa = entregar(texto.trim() || SO_O_ARQUIVO);
    setAviso(recusa);
    if (recusa && sobreOPedido(texto) !== "sim") return; // o que ele escreveu fica no campo; um "sim" não serve mais
    seguida.current = false;
    escuta.cancelar();
    setTexto("");
    if (comMouse) campo.current?.focus();
  };

  // O que foi falado segue o caminho do que é digitado. O que não puder ir fica no
  // campo de texto, em vez de se perder.
  const seguida = useRef(false); // a última pergunta foi falada: depois da resposta, ela ouve mais uma
  const voz = usarVoz((falado) => {
    if (conversa.avisos.length && pedeAvisos(falado, sinalizando)) {
      seguida.current = true;
      return contar();
    }
    const recusa = entregar(falado);
    setAviso(recusa);
    if (!recusa) seguida.current = comandoDaTela(falado)?.faz !== "parar";
    else if (sobreOPedido(falado) !== "sim") escrever(falado);
  });
  useEffect(() => aoMudarVoz(voz.estado), [voz.estado, aoMudarVoz]);
  const { preparar } = cortana;
  const comecou = editando || voz.estado.tipo === "gravando" || escuta.estado.tipo === "captando";
  useEffect(() => { if (comecou && conectada) preparar(); }, [comecou, conectada, preparar]);

  // A escuta para enquanto ela pensa, fala ou o microfone tem outro uso. Assim,
  // a voz da própria Cortana não a chama.
  const { pausar, entregarPara, seguir } = escuta;
  const emUso = ditando || !["inativo", "erro", "duvida"].includes(voz.estado.tipo) || ["preparando", "falando"].includes(fala.estado.tipo);
  const livre = conectada && conversa.carregada && !ativa && !conversa.pendentes.some((p) => !p.erro) && !emUso;
  // Enquanto ela fala, só o nome é ouvido, para interromper. Se o texto dela traz o
  // próprio nome, nem isso: a voz sintetizada se chamaria.
  const falando = fala.estado.tipo === "falando" ? fala.estado.id : undefined;
  const textoFalado = falando === "avisos" ? conversa.avisos.map((a) => a.texto).join(" ") : conversa.mensagens.find((m) => m.id === falando)?.texto;
  const interrompivel = falando !== undefined && conectada && !ativa && !ditando && ["inativo", "erro", "duvida"].includes(voz.estado.tipo) && !!textoFalado && !/cortana/i.test(textoFalado);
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

  // Recolhida, ela continua ouvindo e falando. O que só se resolve aqui dentro abre a conversa sozinho, uma vez:
  // se ele recolher de novo, fica recolhida até surgir outra coisa.
  const precisa = [...conversa.pedidos.map((p) => p.id), falha, aviso, anexo?.nome, ["erro", "duvida"].includes(voz.estado.tipo) && "voz",
    escuta.estado.tipo === "erro" && "escuta", fala.estado.tipo === "erro" && "fala"].filter(Boolean).join("\n");
  const jaPrecisava = useRef<string[]>([]);
  useEffect(() => {
    const itens = precisa ? precisa.split("\n") : [];
    if (itens.some((i) => !jaPrecisava.current.includes(i))) aoPrecisar();
    jaPrecisava.current = itens;
  }, [precisa, aoPrecisar]);

  const [, tique] = useReducer((n: number) => n + 1, 0); // o dia muda e a conversa esfria sem ninguém mexer na tela
  useEffect(() => { const r = setInterval(tique, 60_000); return () => clearInterval(r); }, []);
  const agora = new Date();
  const parada = livre && !podeEnviar && agora.getTime() - (conversa.mensagens.findLast((m) => m.de !== "aviso")?.hora ?? 0) > PARADA;
  const minha = conversa.mensagens.findLast((m) => m.de === "voce")?.texto;

  return (
    <section id="conversa" hidden={recolhida} className={soltando ? "conversa soltando" : "conversa"} aria-label="Conversa com a Cortana">
      <Historico cortana={cortana} noFim={noFim} aoOuvir={fala.ligada ? ouvir : undefined} aoCorrigir={escrever} aoRepetir={repetir}
        aoPerguntar={(p) => mandar(p, undefined, { direto: false })} aoTentar={(p: Pendente) => mandar(p.texto, p.chave, p.extras)}
        aoEditar={(p) => { cortana.descartar(p.chave); if (p.extras?.anexo) setAnexo(p.extras.anexo); escrever(p.texto); }} />

      {conversa.pedidos.map((p) => <Aprovacao key={p.id} pedido={p} ligada={conectada} aoDecidir={(...d) => cortana.decidir(p.id, ...d)} />)}

      {(falha || aviso) && <p className="alerta" role="alert">{falha ?? aviso}</p>}
      {anexo && <PainelAnexo nome={anexo.nome} aoTirar={() => setAnexo(undefined)} />}
      {desatualizada && <div className="voz"><p>Há uma versão nova desta tela.</p><button type="button" className="discreto" onClick={() => location.reload()}>Atualizar</button></div>}
      <PainelEscuta escuta={escuta} />
      <PainelVoz voz={voz} />
      <PainelFala fala={fala} />
      {parada && (
        <ul className="sugestoes" aria-label="Sugestões">
          {sugestoes(agora).map((s) => <li key={s.nome}><button type="button" className="discreto" onClick={() => (s.texto.endsWith(" ") ? escrever(s.texto) : mandarNova(s.texto))}>{s.nome}</button></li>)}
        </ul>
      )}
      <div className="barra">
        <Clipe aoEscolher={escolher} />
        <textarea ref={campo} rows={1} value={texto} maxLength={20_000} autoFocus={comMouse} enterKeyHint="send"
          aria-label="Mensagem para a Cortana" placeholder={anexo ? "Pergunte sobre ele" : "Escreva para a Cortana"}
          onChange={(e) => { setTexto(e.target.value); setAviso(undefined); }}
          onPaste={(e) => {
            const [imagem] = e.clipboardData.files;
            if (!imagem || e.clipboardData.types.includes("text/plain")) return; // do Excel vêm os dois, e vale o texto
            e.preventDefault();
            escolher(new File([imagem], /^image\./.test(imagem.name) ? "Imagem colada.png" : imagem.name, { type: imagem.type }));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!e.repeat) enviar(); }
            if (e.key === "ArrowUp" && !texto && minha) { e.preventDefault(); setTexto(minha); }
          }} />
        {!(ativa && podeEnviar) && <Microfone voz={voz} aoIniciar={() => { escuta.cancelar(); fala.preparar(); }} podeIniciar={conectada && conversa.carregada && !ativa && !ditando} />}
        {ativa && <button type="button" className="parar" disabled={!conectada} onClick={() => void cortana.parar()}>Parar</button>}
        {!(ativa && !podeEnviar) && <button type="button" disabled={!podeEnviar} onClick={enviar}>Enviar</button>}
      </div>
    </section>
  );
}

import { Fragment, useEffect, useState } from "react";
import { renovacao } from "../motor/novidades";
import { duracao, nomeDoModelo, nomeDoPrograma, tamanho, uso, velocidade, type Leitura, type Ligacao } from "../motor/sistema";
import type { Plano } from "../motor/conversa";
import { buscar, type Cortana } from "../usarCortana";

/** Recebe os números enquanto o painel está aberto e a aba, visível. */
function usarSistema(): { leitura?: Leitura; falha?: string } {
  const [agora, setAgora] = useState<{ leitura?: Leitura; falha?: string }>({});
  useEffect(() => {
    let linha: EventSource | undefined;
    const conferir = () => {
      if (document.hidden) { linha?.close(); linha = undefined; return; }
      if (linha) return;
      linha = new EventSource("/motor/sistema");
      linha.onmessage = (e) => setAgora(JSON.parse(e.data));
      linha.onerror = () => setAgora({ falha: "A Cortana não está enviando os dados do computador." });
    };
    conferir();
    document.addEventListener("visibilitychange", conferir);
    return () => { document.removeEventListener("visibilitychange", conferir); linha?.close(); };
  }, []);
  return agora;
}

function Medidor({ nome, valor, detalhe, alto }: { nome: string; valor: number; detalhe: string; alto?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(valor)));
  return (
    <div className={alto ? "medidor alto" : "medidor"}>
      <span>{nome}{alto && <em>{alto}</em>}</span><strong>{v}%</strong>
      <div className="trilho" role="meter" aria-label={nome} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${v}%` }} /></div>
      <small>{detalhe}</small>
    </div>
  );
}

/** Quanto do plano do Claude já foi gasto. O limite é o mesmo para tudo que usa a conta. */
function UsoDoPlano({ plano }: { plano?: Plano }) {
  const agora = new Date();
  const janelas = ([["Últimas 5 horas", plano?.cinco], ["Semana", plano?.semana]] as const).flatMap(([nome, j]) => (j ? [{ nome, ...j }] : []));
  return (
    <>
      <h3>Plano do Claude <small>o mesmo limite do Claude Code e do claude.ai</small></h3>
      {!janelas.length && <p>Aparece depois da primeira resposta da Cortana.</p>}
      <div className="medidores">
        {janelas.map((j) => (j.volta > agora.getTime()
          ? <Medidor key={j.nome} nome={j.nome} valor={j.uso} alto={j.uso >= 85 ? "perto do fim" : undefined} detalhe={renovacao(j.volta, agora)} />
          : <p key={j.nome}>{j.nome}: já renovou. O valor novo vem com a próxima resposta.</p>))}
      </div>
    </>
  );
}

export function Sistema({ cortana }: { cortana: Cortana }) {
  const { leitura: l, falha } = usarSistema();
  const [ligacoes, setLigacoes] = useState<Ligacao[]>();
  useEffect(() => { if (cortana.conexao === "conectada") void buscar<Ligacao[]>("ligacoes").then(setLigacoes, () => {}); }, [cortana.conexao, cortana.conversa.mensagens]);
  return (
    <div className="sistema" tabIndex={0}>
      {falha && <p role="alert">{falha} Feche e abra este painel para tentar de novo.</p>}
      {!l && !falha && <p role="status">Lendo o computador. Leva alguns segundos.</p>}
      {l && (
        <>
          <h3>Computador <small>{l.sistema.replace("Microsoft ", "")}</small></h3>
          <div className="medidores">
            <Medidor nome="Processador" valor={l.cpu} alto={l.cpu >= 90 ? "no limite" : undefined} detalhe={l.processador.replace(/\((R|TM)\)|^\d+th Gen /g, "")} />
            <Medidor nome="Memória" valor={uso(l.memoria)} alto={uso(l.memoria) >= 90 ? "quase cheia" : undefined} detalhe={`${tamanho(l.memoria.livre)} livres de ${tamanho(l.memoria.total)}`} />
            {l.discos.map((d) => (
              <Medidor key={d.letra} nome={`Disco ${d.letra}`} valor={uso(d)} alto={uso(d) >= 90 ? "quase cheio" : undefined} detalhe={`${tamanho(d.livre)} livres de ${tamanho(d.total)}`} />
            ))}
            {l.bateria && <Medidor nome="Bateria" valor={l.bateria.carga} alto={l.bateria.carga <= 20 && !l.bateria.tomada ? "baixa" : undefined} detalhe={l.bateria.tomada ? "Na tomada" : "Fora da tomada"} />}
          </div>
          <dl>
            <dt>Internet</dt><dd>recebendo {velocidade(l.rede.desce)}, enviando {velocidade(l.rede.sobe)}</dd>
            <dt>Disco em uso</dt><dd>{Math.round(l.atividadeDoDisco)}% do tempo</dd>
            <dt>Ligado há</dt><dd>{duracao(l.ligadoHa)}</dd>
          </dl>
          {l.programas.length > 0 && (
            <details>
              <summary>Quem mais usa memória</summary>
              <dl className="programas">{l.programas.map((p) => <div key={p.nome}><dt>{nomeDoPrograma(p.nome)}</dt><dd>{tamanho(p.memoria)}</dd></div>)}</dl>
            </details>
          )}
        </>
      )}
      <UsoDoPlano plano={cortana.conversa.plano} />
      <h3>Ligações <small>o que a Cortana usa</small></h3>
      <dl>
        {ligacoes?.map((x) => <Fragment key={x.nome}><dt>{x.nome}</dt><dd className={x.atencao && "alerta"}>{x.situacao}</dd></Fragment>)}
        <dt>Respostas</dt><dd>{nomeDoModelo(cortana.conversa.modelo) || "ainda não sei o modelo"}, pelo seu plano</dd>
        {l?.ubuntu && <><dt>Ubuntu</dt><dd>{tamanho(l.ubuntu.total - l.ubuntu.livre)} de memória, de até {tamanho(l.ubuntu.total)}</dd></>}
      </dl>
    </div>
  );
}
